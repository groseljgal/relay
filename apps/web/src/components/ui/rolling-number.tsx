/** A short value whose digits roll to their new place, so a change of count is seen, not missed. */
export function RollingNumber({ value }: { readonly value: string }) {
  // Counted from the right: the ones stay the ones when a digit joins in front.
  const characters = [...value].map((character, index) => ({
    character,
    key: value.length - index,
  }));
  return (
    <span className="rolling-number">
      <span className="sr-only">{value}</span>
      <span aria-hidden className="flex">
        {characters.map(({ character, key }) =>
          /\d/.test(character) ? (
            <span key={key} data-digit="" style={{ "--digit": character } as React.CSSProperties} />
          ) : (
            <span key={key}>{character}</span>
          ),
        )}
      </span>
    </span>
  );
}
