import { esquemaId } from '../schemas/usuarios.schemas.js';
import { esquemaPunto } from '../schemas/pedidos.schemas.js';
import { esquemaCategoria, esquemaIdCategoria, esquemaPerfil, esquemaPeriodo, esquemaUmbral } from '../schemas/eft.schemas.js';
import * as servicio from '../services/eft.service.js';

// Controladores de los módulos finales: validan la entrada con Zod, llaman al servicio y fijan el estado HTTP.
export async function listarCategorias(req, res) { res.json(await servicio.listarCategorias()); }
export async function crearCategoria(req, res) { res.status(201).json(await servicio.crearCategoria(esquemaCategoria.parse(req.body))); }
export async function renombrarCategoria(req, res) {
  res.json(await servicio.renombrarCategoria(esquemaIdCategoria.parse(req.params).id, esquemaCategoria.parse(req.body)));
}
export async function eliminarCategoria(req, res) {
  await servicio.eliminarCategoria(esquemaIdCategoria.parse(req.params).id);
  res.status(204).end();
}
export async function criticos(req, res) { res.json(await servicio.productosCriticos(esquemaUmbral.parse(req.query).umbral)); }
export async function actualizarPerfil(req, res) { res.json(await servicio.actualizarPerfil(req.usuario, esquemaPerfil.parse(req.body))); }
export async function historial(req, res) { res.json(await servicio.historialDeUsuario(esquemaId.parse(req.params).id)); }
export async function comprobante(req, res) { res.json(await servicio.comprobante(esquemaId.parse(req.params).id, req.usuario)); }
export async function seguimiento(req, res) { res.json(await servicio.seguimiento(esquemaId.parse(req.params).id, req.usuario)); }
export async function ubicacion(req, res) {
  res.json(await servicio.informarUbicacion(esquemaId.parse(req.params).id, esquemaPunto.parse(req.body), req.usuario));
}
export async function distribucion(req, res) { res.json(await servicio.reporteDistribucion(esquemaPeriodo.parse(req.query))); }
export async function cobros(req, res) { res.json(await servicio.registroCobros(esquemaPeriodo.parse(req.query))); }
