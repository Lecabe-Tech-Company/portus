import { Fragment } from 'react';

/** Nome técnico ou endereço que quebra depois de _ / . @ - e nunca no meio da palavra, se couber. O texto copiado não muda. */
export function Breakable({ text }: { text: string }) {
  return text.split(/(?<=[_/.@-])(?=\w)/).map((part, index) => <Fragment key={index}>{index > 0 && <wbr />}{part}</Fragment>);
}
