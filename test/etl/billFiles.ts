// Congress's bulk files for the tests of etl/billFacts.ts: real bills of the
// 119th Congress, as published on December 25, 2026, in zips made here.
import { readFileSync } from 'node:fs'
import { crc32, deflateRawSync } from 'node:zlib'

export const FIXTURES = {
  ordinary: 'BILLSTATUS-119hr3625.xml',
  // Four committees, two of them with a subcommittee, and a related bill.
  committees: 'BILLSTATUS-119hr3924.xml',
  noPolicyArea: 'BILLSTATUS-119s5957.xml',
  // Its own <title> is older than the title Congress.gov shows.
  oldTitle: 'BILLSTATUS-119s5172.xml',
  withdrawn: 'BILLSTATUS-119sres499.xml',
  jointResolution: 'BILLSTATUS-119sjres48.xml',
}
export const bill = (name: keyof typeof FIXTURES) => readFileSync(new URL(`../fixtures/billStatus/${FIXTURES[name]}`, import.meta.url), 'utf8')

/** The same bill under another number. */
export const numbered = (xml: string, number: number) => xml.replace(/<number>\d+<\/number>/, `<number>${number}</number>`)

const fields = (...values: [value: number, bytes: 2 | 4][]) => Buffer.concat(values.map(([value, bytes]) => {
  const field = Buffer.alloc(bytes)
  field.writeUIntLE(value, 0, bytes)
  return field
}))

/** The same bill, last changed on another day. */
export const changedOn = (xml: string, date: string) => textOn(xml.replace(/<updateDate>[^<]*</, `<updateDate>${date}T12:00:00Z<`), date)
/** The same bill, whose text came on another day. */
export const textOn = (xml: string, date: string) => xml.replace(/<updateDateIncludingText>[^<]*</, `<updateDateIncludingText>${date}T12:00:00Z<`)

/** A zip as Congress publishes it: sizes and checksums stand after each entry, and in the list at the end. */
export function zipOf(...bills: string[]): Buffer {
  const entries: Buffer[] = []
  const list: Buffer[] = []
  let at = 0
  for (const [i, xml] of bills.entries()) {
    const name = Buffer.from(`BILLSTATUS-${i + 1}.xml`)
    const data = Buffer.from(xml)
    const packed = deflateRawSync(data)
    const sums = fields([crc32(data), 4], [packed.length, 4], [data.length, 4])
    const entry = Buffer.concat([
      fields([0x04034b50, 4], [20, 2], [0x808, 2], [8, 2], [0, 4], [0, 4], [0, 4], [0, 4], [name.length, 2], [0, 2]), name,
      packed, fields([0x08074b50, 4]), sums,
    ])
    entries.push(entry)
    list.push(fields([0x02014b50, 4], [20, 2], [20, 2], [0x808, 2], [8, 2], [0, 4]), sums,
      fields([name.length, 2], [0, 2], [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), name)
    at += entry.length
  }
  const index = Buffer.concat(list)
  return Buffer.concat([...entries, index, fields([0x06054b50, 4], [0, 4], [bills.length, 2], [bills.length, 2], [index.length, 4], [at, 4], [0, 2])])
}

/** govinfo.gov with these zips, by "119-hr". It answers 404 for every other one, as it does before a Congress has any. */
export function govinfo(files: Record<string, Buffer>): typeof fetch {
  return (async (url: string) => {
    const zip = files[/BILLSTATUS-(\d+-[a-z]+)\.zip$/.exec(url)![1]]
    return zip ? new Response(new Uint8Array(zip)) : new Response('<html>Not Found</html>', { status: 404 })
  }) as typeof fetch
}
