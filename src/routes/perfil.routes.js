import { Router } from 'express';
import * as authController from '../controllers/auth.controller.js';
import * as controlador from '../controllers/eft.controller.js';
import { autenticar } from '../security/autenticar.js';

// Cada cuenta consulta y edita solo su propio perfil: la identidad sale del token, no de la URL.
export const perfilRoutes = Router();
perfilRoutes.use(autenticar);
perfilRoutes.get('/', authController.perfil);
perfilRoutes.patch('/', controlador.actualizarPerfil);
