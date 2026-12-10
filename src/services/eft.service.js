import { consultar, enTransaccion } from '../config/baseDatos.js';
import { ErrorApi } from '../errores/ErrorApi.js';
import * as pedidos from '../repositories/pedidos.repository.js';
import * as usuarios from '../repositories/usuarios.repository.js';
import { obtenerPerfil } from './auth.service.js';

// ---------- Categorías ----------
export async function listarCategorias() {
  const { rows } = await consultar(`SELECT c.id, c.nombre, COUNT(p.codigo) FILTER (WHERE p.estado='activo')::int AS productos
    FROM categoria c LEFT JOIN producto p ON p.categoria_id=c.id GROUP BY c.id ORDER BY c.nombre`);
  return rows;
}

const errorCategoria = (error) => {
  if (error.code === '23505') return new ErrorApi(409, 'CATEGORIA_EXISTENTE', 'Ya existe una categoría con ese nombre.');
  if (['23503', '23001'].includes(error.code)) return new ErrorApi(409, 'CATEGORIA_EN_USO', 'La categoría tiene productos y no se puede eliminar.');
  return error;
};

export async function crearCategoria({ nombre }) {
  try {
    const { rows } = await consultar('INSERT INTO categoria (nombre) VALUES ($1) RETURNING id, nombre', [nombre]);
    return { ...rows[0], productos: 0 };
  } catch (error) { throw errorCategoria(error); }
}

export async function renombrarCategoria(id, { nombre }) {
  try {
    const { rows } = await consultar('UPDATE categoria SET nombre=$2 WHERE id=$1 RETURNING id, nombre', [id, nombre]);
    if (!rows[0]) throw new ErrorApi(404, 'CATEGORIA_NO_ENCONTRADA', 'La categoría no existe.');
    return rows[0];
  } catch (error) { throw errorCategoria(error); }
}

export async function eliminarCategoria(id) {
  try {
    const { rowCount } = await consultar('DELETE FROM categoria WHERE id=$1', [id]);
    if (!rowCount) throw new ErrorApi(404, 'CATEGORIA_NO_ENCONTRADA', 'La categoría no existe.');
  } catch (error) { throw errorCategoria(error); }
}

// ---------- Ítems críticos ----------
export async function productosCriticos(umbral) {
  const { rows } = await consultar(`SELECT p.codigo, p.nombre, c.nombre AS categoria, p.stock, $1::int AS umbral
    FROM producto p JOIN categoria c ON c.id=p.categoria_id
    WHERE p.estado='activo' AND p.stock <= $1 ORDER BY p.stock, p.codigo`, [umbral]);
  return rows;
}

// ---------- Perfil ----------
export async function actualizarPerfil(usuario, datos) {
  if (usuario.rol !== 'cliente' && (datos.direccion !== undefined || datos.zonaId !== undefined)) {
    throw new ErrorApi(400, 'VALIDACION', 'Solo una cuenta de cliente tiene dirección y zona de despacho.');
  }
  try {
    await enTransaccion(async (db) => {
      if (datos.nombre !== undefined || datos.apellidos !== undefined) {
        await db.query(`UPDATE usuario SET nombre=COALESCE($2,nombre), apellidos=COALESCE($3,apellidos), actualizado_en=now()
          WHERE id=$1`, [usuario.id, datos.nombre ?? null, datos.apellidos ?? null]);
      }
      if (datos.direccion !== undefined) await db.query('UPDATE perfil_cliente SET direccion=$2 WHERE usuario_id=$1', [usuario.id, datos.direccion]);
      if (datos.zonaId !== undefined) await db.query('UPDATE perfil_cliente SET zona_id=$2 WHERE usuario_id=$1', [usuario.id, datos.zonaId]);
    });
  } catch (error) {
    if (error.code === '23503') throw new ErrorApi(400, 'VALIDACION', 'Revisa los datos enviados.', { zonaId: 'La zona de despacho no existe.' });
    throw error;
  }
  return obtenerPerfil(await usuarios.buscarPorId(usuario.id));
}

// ---------- Historial por usuario (administración) ----------
export async function historialDeUsuario(id) {
  const { rows } = await consultar('SELECT id, nombre, apellidos, correo, rol FROM usuario WHERE id=$1', [id]);
  if (!rows[0]) throw new ErrorApi(404, 'USUARIO_NO_ENCONTRADO', 'El usuario no existe.');
  return { usuario: rows[0], pedidos: await pedidos.listarDeUsuario(id) };
}

// ---------- Comprobante y seguimiento ----------
export function comprobarAcceso(pedido, actor) {
  if (!pedido) throw new ErrorApi(404, 'PEDIDO_NO_ENCONTRADO', 'El pedido no existe.');
  if ((actor.rol === 'cliente' && pedido.clienteId !== actor.id)
    || (actor.rol === 'repartidor' && pedido.repartidorId !== actor.id)) {
    throw new ErrorApi(403, 'PERMISO_DENEGADO', 'No tienes permiso para acceder a ese pedido.');
  }
}

export async function comprobante(id, actor) {
  const pedido = await pedidos.obtener(id);
  comprobarAcceso(pedido, actor);
  return {
    folio: `GV-${String(pedido.numero).padStart(6, '0')}`,
    id: pedido.id, numero: pedido.numero, emitidoEn: new Date().toISOString(), fechaPedido: pedido.fechaCreacion,
    cliente: { nombre: `${pedido.nombre} ${pedido.apellidos}`, correo: pedido.correo, tipoCliente: pedido.tipoCliente },
    entrega: { direccion: pedido.direccion, zona: pedido.zonaNombre, tiempoEstimado: pedido.tiempoEstimado },
    lineas: pedido.lineas, total: pedido.total, estado: pedido.estado, repartidor: pedido.repartidor,
    pago: { medio: 'Efectivo al entregar', cobradoEn: pedido.cobradoEn },
  };
}

// El cliente ve la ubicación del repartidor solo de su propio pedido y mientras está en camino.
export async function seguimiento(id, actor) {
  const pedido = await pedidos.obtener(id);
  comprobarAcceso(pedido, actor);
  const enRuta = pedido.estado === 'en_camino' && pedido.ubicacionLat !== null;
  return {
    id: pedido.id, numero: pedido.numero, estado: pedido.estado, repartidor: pedido.repartidor,
    destino: { lat: pedido.destinoLat, lng: pedido.destinoLng, direccion: pedido.direccion },
    ubicacionRepartidor: enRuta ? { lat: pedido.ubicacionLat, lng: pedido.ubicacionLng, actualizadaEn: pedido.ubicacionEn } : null,
  };
}

// Solo el repartidor asignado informa su posición, y solo mientras el pedido va en camino.
export async function informarUbicacion(id, punto, actor) {
  await enTransaccion(async (db) => {
    await db.query('SELECT id FROM pedido WHERE id=$1 FOR UPDATE', [id]);
    const pedido = await pedidos.obtener(id, db);
    if (!pedido) throw new ErrorApi(404, 'PEDIDO_NO_ENCONTRADO', 'El pedido no existe.');
    if (pedido.repartidorId !== actor.id) throw new ErrorApi(403, 'PERMISO_DENEGADO', 'Solo el repartidor asignado informa la ubicación.');
    if (pedido.estado !== 'en_camino') throw new ErrorApi(409, 'PEDIDO_NO_EN_CAMINO', 'La ubicación se informa solo mientras el pedido va en camino.');
    await db.query('UPDATE pedido SET ubicacion_lat=$2, ubicacion_lng=$3, ubicacion_en=now() WHERE id=$1', [id, punto.lat, punto.lng]);
  });
  // Se lee después del COMMIT para devolver la ubicación ya guardada.
  return seguimiento(id, actor);
}

// ---------- Reportes ----------
// Período en hora de Chile; sin fechas, el día de hoy.
function rango({ desde, hasta }) {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
  return { desde: desde ?? hasta ?? hoy, hasta: hasta ?? desde ?? hoy };
}
const ENTRE = `>= ($1::date AT TIME ZONE 'America/Santiago') AND %c < (($2::date + 1) AT TIME ZONE 'America/Santiago')`;
const entre = (columna) => `${columna} ${ENTRE.replace('%c', columna)}`;

export async function reporteDistribucion(periodo) {
  const { desde, hasta } = rango(periodo);
  const valores = [desde, hasta];
  const [estados, repartidores, productos, cobros, criticos] = await Promise.all([
    consultar(`SELECT estado, COUNT(*)::int AS cantidad, COALESCE(SUM(total),0)::int AS monto
      FROM pedido WHERE ${entre('creado_en')} GROUP BY estado ORDER BY estado`, valores),
    consultar(`SELECT repartidor_nombre AS repartidor, COUNT(*)::int AS entregas, COALESCE(SUM(total),0)::int AS cobrado
      FROM pedido WHERE estado='entregado' AND ${entre('cobrado_en')} GROUP BY repartidor_nombre ORDER BY entregas DESC, repartidor`, valores),
    consultar(`SELECT pr.codigo, pr.nombre, SUM(l.cantidad)::int AS unidades, SUM(l.cantidad*l.precio_unitario)::int AS monto
      FROM linea_pedido l JOIN pedido p ON p.id=l.pedido_id JOIN producto pr ON pr.codigo=l.producto_codigo
      WHERE ${entre('p.creado_en')} GROUP BY pr.codigo, pr.nombre ORDER BY unidades DESC, pr.codigo`, valores),
    consultar(`SELECT COUNT(*)::int AS entregas, COALESCE(SUM(total),0)::int AS total
      FROM pedido WHERE estado='entregado' AND ${entre('cobrado_en')}`, valores),
    productosCriticos(10),
  ]);
  return {
    periodo: { desde, hasta },
    pedidosPorEstado: estados.rows,
    entregasPorRepartidor: repartidores.rows,
    unidadesPorProducto: productos.rows,
    cobros: cobros.rows[0],
    criticos,
  };
}

export async function registroCobros(periodo) {
  const { desde, hasta } = rango(periodo);
  const { rows } = await consultar(`SELECT p.id, p.numero, p.cobrado_en AS "cobradoEn", p.total AS monto, p.repartidor_nombre AS repartidor,
      p.nombre_contacto || ' ' || p.apellidos_contacto AS cliente, z.nombre AS zona
    FROM pedido p JOIN zona_despacho z ON z.id=p.zona_id
    WHERE p.estado='entregado' AND ${entre('p.cobrado_en')} ORDER BY p.cobrado_en DESC`, [desde, hasta]);
  return { periodo: { desde, hasta }, total: rows.reduce((suma, fila) => suma + fila.monto, 0), cobros: rows };
}
