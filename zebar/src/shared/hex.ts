/** Text as the helper takes it: its bytes in hex, so that no character can be taken for something else. */
export const toHex = (text: string) => Array.from(new TextEncoder().encode(text), byte => byte.toString(16).padStart(2, '0')).join('');
