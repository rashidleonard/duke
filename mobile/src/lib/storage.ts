// On the web, the browser already has localStorage.
export const authStorage = typeof window !== 'undefined' ? window.localStorage : undefined;
