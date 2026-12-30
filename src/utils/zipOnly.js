/**
 * What a ZIP code field does with a text that is pasted or dropped into it. The
 * field keeps five characters: of an address that is the house number, and some
 * place can have it as its ZIP code. So only a whole ZIP code goes in, with or
 * without its four more digits. Anything else leaves the field empty.
 * `set` gets the ZIP code or "", and the field.
 */
export function zipOnly(set) {
  const take = (event) => {
    event.preventDefault()
    const text = (event.clipboardData || event.dataTransfer).getData('text')
    set(/^\s*(\d{5})(?:-?\d{4})?\s*$/.exec(text)?.[1] ?? '', event.currentTarget)
  }
  return { onPaste: take, onDrop: take }
}
