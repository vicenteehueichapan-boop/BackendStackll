import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApp } from '../../src/app.js';
import { pool } from '../../src/config/baseDatos.js';
import { hashearContrasena } from '../../src/security/contrasenas.js';

// Módulos finales del EFT: categorías, críticos, perfil, historial, comprobante, mapa y reportes.
const app = crearApp();
const prefijo = 'eft-';
const cuentas = {};
const tokens = {};
const como = (rol) => ({ Authorization: `Bearer ${tokens[rol]}` });
let pedido;

beforeAll(async () => {
  const hash = await hashearContrasena('Pruebas2026!');
  for (const [indice, rol] of ['administracion', 'operadora', 'repartidor', 'repartidorOtro', 'cliente', 'clienteOtro'].entries()) {
    const correo = `${prefijo}${rol.toLowerCase()}@ejemplo.cl`;
    const { rows } = await pool.query(`INSERT INTO usuario (nombre,apellidos,correo,rol,hash_contrasena)
      VALUES ('Usuario','Pruebas',$1,$2,$3) RETURNING id`, [correo, rol.replace('Otro', ''), hash]);
    cuentas[rol] = rows[0].id;
    if (rol.startsWith('cliente')) {
      await pool.query("INSERT INTO perfil_cliente (usuario_id,run,tipo_cliente) VALUES ($1,$2,'residencial')", [rows[0].id, `2900000${indice}K`]);
    }
    tokens[rol] = (await request(app).post('/api/v1/auth/login').send({ correo, contrasena: 'Pruebas2026!' }).expect(200)).body.accessToken;
  }
  await pool.query(`INSERT INTO producto (codigo,nombre,descripcion,unidad,categoria_id,precio_residencial,precio_comercial,stock)
    VALUES ('ZZ993','Cilindro EFT','Registro ficticio para pruebas','Unidad',(SELECT id FROM categoria WHERE nombre='Cilindros de Gas'),5000,4500,3)`);
});

afterAll(async () => {
  await pool.query('DELETE FROM pedido WHERE usuario_id=ANY($1::uuid[])', [Object.values(cuentas)]);
  await pool.query("DELETE FROM producto WHERE codigo='ZZ993'");
  await pool.query("DELETE FROM categoria WHERE nombre LIKE 'EFT %'");
  await pool.query('DELETE FROM usuario WHERE correo LIKE $1', [`${prefijo}%`]);
  await pool.end();
});

describe('Categorías', () => {
  it('lista categorías públicas con su cantidad de productos', async () => {
    const { body } = await request(app).get('/api/v1/categorias').expect(200);
    expect(body.find((c) => c.nombre === 'Cilindros de Gas').productos).toBeGreaterThan(0);
  });
  it('solo administración crea, renombra y elimina; rechaza duplicados y categorías en uso', async () => {
    await request(app).post('/api/v1/categorias').send({ nombre: 'EFT Sin token' }).expect(401);
    await request(app).post('/api/v1/categorias').set(como('operadora')).send({ nombre: 'EFT Operadora' }).expect(403);
    await request(app).post('/api/v1/categorias').set(como('administracion')).send({ nombre: 'x' }).expect(400);
    const { body: creada } = await request(app).post('/api/v1/categorias').set(como('administracion')).send({ nombre: 'EFT Repuestos' }).expect(201);
    await request(app).post('/api/v1/categorias').set(como('administracion')).send({ nombre: 'EFT Repuestos' }).expect(409);
    const { body: renombrada } = await request(app).put(`/api/v1/categorias/${creada.id}`).set(como('administracion')).send({ nombre: 'EFT Repuestos y kits' }).expect(200);
    expect(renombrada.nombre).toBe('EFT Repuestos y kits');
    await request(app).put('/api/v1/categorias/999999').set(como('administracion')).send({ nombre: 'EFT Nada' }).expect(404);
    const usada = (await request(app).get('/api/v1/categorias')).body.find((c) => c.nombre === 'Cilindros de Gas');
    const { body: conflicto } = await request(app).delete(`/api/v1/categorias/${usada.id}`).set(como('administracion')).expect(409);
    expect(conflicto.error.codigo).toBe('CATEGORIA_EN_USO');
    await request(app).delete(`/api/v1/categorias/${creada.id}`).set(como('administracion')).expect(204);
  });
});

describe('Ítems críticos', () => {
  it('calcula los productos bajo el umbral con datos reales', async () => {
    await request(app).get('/api/v1/productos/criticos').set(como('cliente')).expect(403);
    const { body } = await request(app).get('/api/v1/productos/criticos?umbral=5').set(como('operadora')).expect(200);
    expect(body.some((p) => p.codigo === 'ZZ993')).toBe(true);
    expect(body.every((p) => p.stock <= 5)).toBe(true);
    await request(app).get('/api/v1/productos/criticos?umbral=-1').set(como('administracion')).expect(400);
  });
});

describe('Perfil', () => {
  it('cada cuenta edita sus datos permitidos y no puede cambiar su rol', async () => {
    const { body } = await request(app).patch('/api/v1/perfil').set(como('cliente')).send({ nombre: 'Ana', direccion: 'Calle Nueva 456', zonaId: 'sur' }).expect(200);
    expect(body).toMatchObject({ nombre: 'Ana', perfil: { direccion: 'Calle Nueva 456', zonaId: 'sur' } });
    expect(JSON.stringify(body)).not.toMatch(/versionSesion|hash/);
    await request(app).patch('/api/v1/perfil').set(como('cliente')).send({ rol: 'administracion' }).expect(400);
    await request(app).patch('/api/v1/perfil').set(como('cliente')).send({ zonaId: 'inexistente' }).expect(400);
    await request(app).patch('/api/v1/perfil').set(como('operadora')).send({ direccion: 'Sin perfil cliente' }).expect(400);
    await request(app).patch('/api/v1/perfil').send({ nombre: 'Sin token' }).expect(401);
  });
});

describe('Pedido con mapa, reasignación, comprobante y seguimiento', () => {
  it('rechaza un punto de entrega fuera de la cobertura', async () => {
    await request(app).post('/api/v1/pedidos').set(como('cliente')).send({
      nombre: 'Ana', apellidos: 'Pruebas', correo: 'ana@ejemplo.cl', direccion: 'Calle ficticia 123', zonaId: 'centro',
      tipoCliente: 'residencial', destino: { lat: -33.45, lng: -70.66 }, lineas: [{ codigo: 'ZZ993', cantidad: 1, precioEsperado: 5000 }],
    }).expect(400);
  });
  it('guarda el punto de entrega y emite un comprobante consultable solo por quien corresponde', async () => {
    ({ body: pedido } = await request(app).post('/api/v1/pedidos').set(como('cliente')).send({
      nombre: 'Ana', apellidos: 'Pruebas', correo: 'ana@ejemplo.cl', direccion: 'Calle ficticia 123', zonaId: 'centro',
      tipoCliente: 'residencial', destino: { lat: -36.6, lng: -72.1 }, lineas: [{ codigo: 'ZZ993', cantidad: 1, precioEsperado: 5000 }],
    }).expect(201));
    expect(pedido).toMatchObject({ destinoLat: -36.6, destinoLng: -72.1 });
    const { body: comprobante } = await request(app).get(`/api/v1/pedidos/${pedido.id}/comprobante`).set(como('cliente')).expect(200);
    expect(comprobante).toMatchObject({ numero: pedido.numero, total: 5000, pago: { medio: 'Efectivo al entregar' } });
    expect(comprobante.folio).toMatch(/^GV-\d{6}$/);
    await request(app).get(`/api/v1/pedidos/${pedido.id}/comprobante`).set(como('clienteOtro')).expect(403);
  });
  it('permite reasignar antes del reparto y bloquea la ubicación hasta que el pedido va en camino', async () => {
    const asignar = (repartidor) => request(app).patch(`/api/v1/pedidos/${pedido.id}/asignacion`).set(como('operadora')).send({ repartidorId: cuentas[repartidor] });
    await asignar('repartidorOtro').expect(200);
    const { body: reasignado } = await asignar('repartidor').expect(200);
    expect(reasignado).toMatchObject({ estado: 'asignado', repartidorId: cuentas.repartidor });
    const punto = { lat: -36.61, lng: -72.09 };
    await request(app).put(`/api/v1/pedidos/${pedido.id}/ubicacion`).set(como('repartidor')).send(punto).expect(409);
    await request(app).patch(`/api/v1/pedidos/${pedido.id}/estado`).set(como('repartidor')).send({ estado: 'en_camino' }).expect(200);
    await asignar('repartidorOtro').expect(409);
    await request(app).put(`/api/v1/pedidos/${pedido.id}/ubicacion`).set(como('repartidorOtro')).send(punto).expect(403);
    await request(app).put(`/api/v1/pedidos/${pedido.id}/ubicacion`).set(como('cliente')).send(punto).expect(403);
    const { body } = await request(app).put(`/api/v1/pedidos/${pedido.id}/ubicacion`).set(como('repartidor')).send(punto).expect(200);
    expect(body.ubicacionRepartidor).toMatchObject(punto);
  });
  it('el cliente sigue su pedido en el mapa; otro cliente no puede verlo', async () => {
    const { body } = await request(app).get(`/api/v1/pedidos/${pedido.id}/seguimiento`).set(como('cliente')).expect(200);
    expect(body).toMatchObject({ estado: 'en_camino', destino: { lat: -36.6, lng: -72.1 }, ubicacionRepartidor: { lat: -36.61, lng: -72.09 } });
    await request(app).get(`/api/v1/pedidos/${pedido.id}/seguimiento`).set(como('clienteOtro')).expect(403);
    await request(app).get('/api/v1/pedidos/00000000-0000-7000-8000-000000000000/seguimiento').set(como('operadora')).expect(404);
  });
  it('al entregar, oculta la ubicación del repartidor y registra el cobro', async () => {
    await request(app).patch(`/api/v1/pedidos/${pedido.id}/estado`).set(como('repartidor')).send({ estado: 'entregado' }).expect(200);
    const { body } = await request(app).get(`/api/v1/pedidos/${pedido.id}/seguimiento`).set(como('cliente')).expect(200);
    expect(body.ubicacionRepartidor).toBeNull();
    const { body: comprobante } = await request(app).get(`/api/v1/pedidos/${pedido.id}/comprobante`).set(como('cliente')).expect(200);
    expect(comprobante.pago.cobradoEn).toBeTruthy();
  });
});

describe('Historial por usuario y reportes', () => {
  it('administración consulta el historial de un cliente y de un repartidor', async () => {
    await request(app).get(`/api/v1/usuarios/${cuentas.cliente}/pedidos`).set(como('operadora')).expect(403);
    const { body } = await request(app).get(`/api/v1/usuarios/${cuentas.cliente}/pedidos`).set(como('administracion')).expect(200);
    expect(body.pedidos.map((p) => p.id)).toContain(pedido.id);
    const { body: entregas } = await request(app).get(`/api/v1/usuarios/${cuentas.repartidor}/pedidos`).set(como('administracion')).expect(200);
    expect(entregas.pedidos.map((p) => p.id)).toContain(pedido.id);
    await request(app).get('/api/v1/usuarios/00000000-0000-7000-8000-000000000000/pedidos').set(como('administracion')).expect(404);
  });
  it('el reporte de distribución y el registro de cobros salen de los pedidos guardados', async () => {
    await request(app).get('/api/v1/reportes/distribucion').set(como('cliente')).expect(403);
    const { body } = await request(app).get('/api/v1/reportes/distribucion').set(como('operadora')).expect(200);
    expect(body.pedidosPorEstado.find((e) => e.estado === 'entregado').cantidad).toBeGreaterThan(0);
    expect(body.entregasPorRepartidor.length).toBeGreaterThan(0);
    expect(body.cobros.total).toBeGreaterThanOrEqual(5000);
    await request(app).get('/api/v1/reportes/cobros').set(como('operadora')).expect(403);
    const { body: cobros } = await request(app).get('/api/v1/reportes/cobros').set(como('administracion')).expect(200);
    expect(cobros.cobros.some((c) => c.id === pedido.id && c.monto === 5000)).toBe(true);
    await request(app).get('/api/v1/reportes/cobros?desde=2026-13-01').set(como('administracion')).expect(400);
    await request(app).get('/api/v1/reportes/cobros?desde=2026-12-10&hasta=2026-12-01').set(como('administracion')).expect(400);
  });
});
