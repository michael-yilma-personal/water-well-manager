import { useState } from 'react';

/**
 * The one field a refused save points at.
 *
 * `refuse(id)` moves focus to the input with that id and marks it invalid;
 * the mark stays until that field is changed (`touched(id)`) or the form is
 * reset or saved (`clear()`). Spread `attrs(id)` on the input: it sets the id
 * its label points at and `aria-invalid` while the field is the refused one.
 */
export function useInvalidField() {
  const [invalid, setInvalid] = useState<string | null>(null);
  return {
    refuse: (id: string) => {
      setInvalid(id);
      document.getElementById(id)?.focus();
    },
    touched: (id: string) => setInvalid((current) => (current === id ? null : current)),
    clear: () => setInvalid(null),
    attrs: (id: string) => ({
      id,
      'aria-invalid': invalid === id ? (true as const) : undefined,
    }),
  };
}
