import { z } from "zod";

export const credentialsSchema = z
  .object({
    email: z
      .email()
      .max(254)
      .transform((v) => v.trim().toLowerCase()),
    password: z.string().min(12, "Utiliza al menos 12 caracteres.").max(128),
  })
  .strict();
export const hotelSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    website: z
      .url()
      .max(500)
      .refine((value) => {
        const url = new URL(value);
        return (
          ["http:", "https:"].includes(url.protocol) &&
          !url.username &&
          !url.password
        );
      }, "Introduce una URL http o https sin credenciales."),
    receptionEmail: z.email().max(254),
  })
  .strict();
// El alta puede empezar solo con la web; los datos ausentes quedan pendientes.
export const hotelRegistrationSchema = hotelSchema.extend({
  name: hotelSchema.shape.name.optional().default(""),
  receptionEmail: hotelSchema.shape.receptionEmail.optional().default(""),
});
export const hotelUpdateSchema = z.union([
  hotelSchema,
  hotelSchema.pick({ website: true }),
]);
export const chatSchema = z
  .object({
    question: z.string().trim().min(1).max(500),
    locale: z.enum(["es", "en", "auto"]).default("es"),
  })
  .strict();
export type HotelInput = z.infer<typeof hotelSchema>;
export type Hotel = HotelInput & {
  id: string;
  ownerId: string;
  createdAt: string;
  importJobId?: string;
};
export type Answer = {
  text: string;
  kind: "grounded" | "fallback";
  sourceId: string | null;
  sources?: { label: string; excerpt: string }[];
};
export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
