import { z } from "zod";

const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Ingresa tu correo")
  .max(254)
  .pipe(z.email("Correo no válido"));

export const passwordSchema = z
  .string()
  .min(10, "Mínimo 10 caracteres")
  .max(128, "Máximo 128 caracteres")
  .refine((v) => /[a-zA-Z]/.test(v) && /\d/.test(v), "Debe incluir letras y números");

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Ingresa tu contraseña").max(128),
});

export const registerSchema = z
  .object({
    name: z.string().trim().min(2, "Ingresa tu nombre").max(80),
    email,
    password: passwordSchema,
    confirmPassword: z.string(),
    /** Leer notificaciones bancarias de este correo tras activar la cuenta. */
    wantsEmailSync: z.boolean().default(false),
  })
  .refine((v) => v.password === v.confirmPassword, { message: "Las contraseñas no coinciden", path: ["confirmPassword"] });

export const verifyCodeSchema = z.object({
  code: z.string().trim().transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(/^\d{6}$/, "El código tiene 6 dígitos")),
});

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z
  .object({
    token: z.string().min(20).max(200),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, { message: "Las contraseñas no coinciden", path: ["confirmPassword"] });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Ingresa tu contraseña actual"),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, { message: "Las contraseñas no coinciden", path: ["confirmPassword"] });

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
