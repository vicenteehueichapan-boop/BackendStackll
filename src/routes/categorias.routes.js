import { Router } from 'express';
import * as controlador from '../controllers/eft.controller.js';
import { autenticar } from '../security/autenticar.js';
import { autorizar } from '../security/autorizar.js';

// Lectura pública (filtros del catálogo); escritura solo de administración.
export const categoriasRoutes = Router();
categoriasRoutes.get('/', controlador.listarCategorias);
categoriasRoutes.use(autenticar, autorizar('administracion'));
categoriasRoutes.post('/', controlador.crearCategoria);
categoriasRoutes.put('/:id', controlador.renombrarCategoria);
categoriasRoutes.delete('/:id', controlador.eliminarCategoria);
