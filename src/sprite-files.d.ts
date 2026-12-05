/* Спрайтовые тесты читают png с диска — в браузере этого нет, и @types/node в
   клиенте тоже. Описаны ровно те функции, которые дёргает spriteAnims.test.ts. */
declare module "node:fs" {
  export function readFileSync(file: string | URL, enc: "utf8"): string;
  export function readFileSync(file: string | URL): Uint8Array;
  export function existsSync(file: string | URL): boolean;
}

declare module "*/sprites/png.mjs" {
  export function decode(file: string | URL): { w: number; h: number; data: Uint8Array };
}
