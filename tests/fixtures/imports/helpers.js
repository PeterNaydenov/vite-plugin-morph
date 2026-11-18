export const loud = ({ data }) => String(data).toUpperCase();
export const badge = '<b>{{ text }}</b>';
export const VERSION = 3;
export function viaUseHelper({ data, useHelper }) {
  return useHelper('loud', data);
}
export const cls = ({ styles }) => styles.box;
