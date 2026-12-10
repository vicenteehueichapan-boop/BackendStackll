import { Router } from 'express';
import { consultar } from '../config/baseDatos.js';
import { autenticar } from '../security/autenticar.js';
import { autorizar } from '../security/autorizar.js';
import { repartidores } from '../controllers/pedidos.controller.js';

export const referenciasRoutes = Router();
referenciasRoutes.get('/zonas', async (req, res) => {
  res.json((await consultar('SELECT id,nombre,comunas,dias,horario,tiempo_estimado AS "tiempoEstimado",lat::float8 AS lat,lng::float8 AS lng FROM zona_despacho ORDER BY id')).rows);
});
referenciasRoutes.get('/repartidores', autenticar, autorizar('operadora', 'administracion'), repartidores);
