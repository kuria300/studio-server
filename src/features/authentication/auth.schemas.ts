import { z } from 'zod'

const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address'))

export const registerSchema = z
  .strictObject({
    fullName: z.string().trim().min(1, 'Full name is required').max(120),
    email,
    // bcrypt ignores bytes past 72, so cap the input instead of silently truncating it.
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(72)
      .refine((value) => new Set(value).size >= 4, 'Use at least 4 different characters'),
  })
  .refine((input) => input.password.toLowerCase() !== input.email, {
    message: 'Your password cannot be your email address',
    path: ['password'],
  })

export const loginSchema = z.strictObject({
  email,
  password: z.string().min(1, 'Password is required').max(72),
})

export type RegisterInput = z.output<typeof registerSchema>
export type LoginInput = z.output<typeof loginSchema>
