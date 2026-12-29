/** Off unless the build sets NEXT_PUBLIC_RESEARCH=1. Needs an AI key on the API. */
export const researchEnabled = process.env.NEXT_PUBLIC_RESEARCH === "1";
