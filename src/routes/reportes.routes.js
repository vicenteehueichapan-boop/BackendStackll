import { Router } from 'express';
import * as controlador from '../controllers/eft.controller.js';
import { autenticar } from '../security/autenticar.js';
import { autorizar } from '../security/autorizar.js';

// Reportes calculados con consultas SQL sobre los pedidos persistidos.
export const reportesRoutes = Router();
reportesRoutes.use(autenticar);
reportesRoutes.get('/distribucion', autorizar('operadora', 'administracion'), controlador.distribucion);
reportesRoutes.get('/cobros', autorizar('administracion'), controlador.cobros);
