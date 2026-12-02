import { JOB_TITLE_MAX, passwordSchema, ROLES } from '@teczone/shared';
import { z } from 'zod';

// Puesto opcional; vacío se guarda como null.
const jobTitleSchema = z
  .string()
  .trim()
  .max(JOB_TITLE_MAX, `El puesto admite hasta ${JOB_TITLE_MAX} caracteres`)
  .nullish()
  .transform((v) => v || null);

const rolesSchema = z.array(z.enum(ROLES)).min(1, 'Asigna al menos un rol');

export const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email('Correo inválido'),
  name: z.string().trim().min(2, 'Escribe el nombre'),
  jobTitle: jobTitleSchema,
  password: passwordSchema,
  roles: rolesSchema,
});

export const updateUserSchema = z
  .object({
    name: z.string().trim().min(2).optional(),
    jobTitle: jobTitleSchema.optional(),
    roles: rolesSchema.optional(),
    active: z.boolean().optional(),
    password: passwordSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'No hay cambios');

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
