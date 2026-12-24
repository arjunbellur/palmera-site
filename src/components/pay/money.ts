/** Palmera's way of writing a price: 15.000 FCFA, in both languages. */
export const fcfa = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} FCFA`
