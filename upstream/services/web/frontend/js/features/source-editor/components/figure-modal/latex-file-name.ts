// The name a figure is saved under, made safe to insert as \includegraphics{name}: a % would
// comment out the rest of the line, and # { } \ ~ ^ $ & are TeX syntax. Spaces and _ are fine.
export const latexFileName = (name: string) =>
  name.replace(/[%#{}\\~^$&]/g, '_')
