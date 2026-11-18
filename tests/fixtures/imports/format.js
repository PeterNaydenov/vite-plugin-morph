export const shout = (text) => String(text).toUpperCase();
export default function wrap(text) {
  return `[${text}]`;
}
