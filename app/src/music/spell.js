// Letters, names and places of the keys.
export const LET = 'FCGDAEB',
  PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 },
  NAME = { C: 'C', D: 'D', E: 'E', F: 'F', G: 'G', A: 'A', B: 'B' };
export const STAND = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'So', A: 'La', B: 'Ti' };
export const mark = ({ l, a }) => STAND[l] + (a > 0 ? 'z' : a < 0 ? 'b' : '');
