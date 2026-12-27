import { z } from 'zod'
import { DeliveryOption, PaymentMethod } from '#prisma'

export const KENYA_COUNTIES = [
  'Baringo', 'Bomet', 'Bungoma', 'Busia', 'Elgeyo-Marakwet', 'Embu', 'Garissa', 'Homa Bay',
  'Isiolo', 'Kajiado', 'Kakamega', 'Kericho', 'Kiambu', 'Kilifi', 'Kirinyaga', 'Kisii',
  'Kisumu', 'Kitui', 'Kwale', 'Laikipia', 'Lamu', 'Machakos', 'Makueni', 'Mandera',
  'Marsabit', 'Meru', 'Migori', 'Mombasa', "Murang'a", 'Nairobi', 'Nakuru', 'Nandi',
  'Narok', 'Nyamira', 'Nyandarua', 'Nyeri', 'Samburu', 'Siaya', 'Taita-Taveta', 'Tana River',
  'Tharaka-Nithi', 'Trans Nzoia', 'Turkana', 'Uasin Gishu', 'Vihiga', 'Wajir', 'West Pokot',
] as const

// Accepts 0712 345 678, 0112345678, 254712345678 and +254 712-345-678; stores +254712345678.
// Kenyan mobile numbers start 7 or 1 after the country code (Safaricom, Airtel, Telkom).
export const kenyanPhoneSchema = z
  .string()
  .trim()
  .max(20)
  .transform((value) => value.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^(?:\+?254|0)[17]\d{8}$/, 'Enter a Kenyan mobile number, e.g. 0712 345 678'))
  .transform((value) => `+254${value.slice(-9)}`)

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined))

// Strict: the client sends choices and an address, never prices or totals.
export const startCheckoutSchema = z.strictObject({
  paymentMethod: z.enum([PaymentMethod.MPESA, PaymentMethod.CARD]),
  deliveryOption: z.enum([DeliveryOption.STANDARD, DeliveryOption.NEXT_DAY]),
  phone: kenyanPhoneSchema,
  addressLine1: z.string().trim().min(3, 'Enter your street, building or estate').max(120),
  addressLine2: optionalText(120),
  town: z.string().trim().min(2, 'Enter your town or area').max(60),
  county: z.enum(KENYA_COUNTIES, 'Choose a county'),
  notes: optionalText(300),
})

export type StartCheckoutInput = z.output<typeof startCheckoutSchema>
