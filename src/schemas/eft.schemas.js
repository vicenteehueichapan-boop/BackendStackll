import { z } from 'zod';

// Entradas de los módulos finales (EFT). .strict() rechaza campos no previstos.

export const esquemaCategoria = z.object({
  nombre: z.string().trim().min(3, 'El nombre debe tener al menos 3 caracteres.').max(60, 'Máximo 60 caracteres.'),
}).strict();
export const esquemaIdCategoria = z.object({ id: z.coerce.number().int().positive() });

export const esquemaUmbral = z.object({ umbral: z.coerce.number().int().min(0).max(1000).default(10) }).strict();

// Un período sin fechas usa el día de hoy (hora de Chile). Máximo un año para acotar la consulta.
export const esquemaPeriodo = z.object({
  desde: z.iso.date('Usa el formato AAAA-MM-DD.').optional(),
  hasta: z.iso.date('Usa el formato AAAA-MM-DD.').optional(),
}).strict().refine((p) => !p.desde || !p.hasta || p.desde <= p.hasta, { message: 'La fecha inicial no puede ser posterior a la final.', path: ['desde'] });

// Datos personales que cada cuenta puede cambiar por sí misma. El rol, el correo y el RUN no se editan aquí.
export const esquemaPerfil = z.object({
  nombre: z.string().trim().min(2, 'Ingresa tu nombre.').max(80),
  apellidos: z.string().trim().min(2, 'Ingresa tus apellidos.').max(80),
  direccion: z.string().trim().max(200).optional(),
  zonaId: z.string().trim().regex(/^[a-z]+$/, 'La zona de despacho no es válida.').nullable().optional(),
}).partial().strict().refine((datos) => Object.keys(datos).length > 0, 'Envía al menos un campo.');
