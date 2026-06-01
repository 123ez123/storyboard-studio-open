const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[i] = c >>> 0
  }
  return table
})()

export interface ZipEntryInput {
  path: string
  data: Buffer | string
}

interface CentralEntry {
  name: Buffer
  crc: number
  size: number
  offset: number
  time: number
  date: number
}

function crc32(buffer: Buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear())
  const time =
    (date.getHours() << 11) |
    (date.getMinutes() << 5) |
    Math.floor(date.getSeconds() / 2)
  const dosDate =
    ((year - 1980) << 9) |
    ((date.getMonth() + 1) << 5) |
    date.getDate()
  return { time, date: dosDate }
}

function normalizeZipPath(value: string) {
  return value.replace(/\\/g, '/').replace(/^\/+/, '')
}

function localHeader(entry: CentralEntry) {
  const header = Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50, 0)
  header.writeUInt16LE(20, 4)
  header.writeUInt16LE(0x0800, 6)
  header.writeUInt16LE(0, 8)
  header.writeUInt16LE(entry.time, 10)
  header.writeUInt16LE(entry.date, 12)
  header.writeUInt32LE(entry.crc, 14)
  header.writeUInt32LE(entry.size, 18)
  header.writeUInt32LE(entry.size, 22)
  header.writeUInt16LE(entry.name.length, 26)
  header.writeUInt16LE(0, 28)
  return Buffer.concat([header, entry.name])
}

function centralHeader(entry: CentralEntry) {
  const header = Buffer.alloc(46)
  header.writeUInt32LE(0x02014b50, 0)
  header.writeUInt16LE(20, 4)
  header.writeUInt16LE(20, 6)
  header.writeUInt16LE(0x0800, 8)
  header.writeUInt16LE(0, 10)
  header.writeUInt16LE(entry.time, 12)
  header.writeUInt16LE(entry.date, 14)
  header.writeUInt32LE(entry.crc, 16)
  header.writeUInt32LE(entry.size, 20)
  header.writeUInt32LE(entry.size, 24)
  header.writeUInt16LE(entry.name.length, 28)
  header.writeUInt16LE(0, 30)
  header.writeUInt16LE(0, 32)
  header.writeUInt16LE(0, 34)
  header.writeUInt16LE(0, 36)
  header.writeUInt32LE(0, 38)
  header.writeUInt32LE(entry.offset, 42)
  return Buffer.concat([header, entry.name])
}

function endOfCentralDirectory(entryCount: number, centralSize: number, centralOffset: number) {
  const footer = Buffer.alloc(22)
  footer.writeUInt32LE(0x06054b50, 0)
  footer.writeUInt16LE(0, 4)
  footer.writeUInt16LE(0, 6)
  footer.writeUInt16LE(entryCount, 8)
  footer.writeUInt16LE(entryCount, 10)
  footer.writeUInt32LE(centralSize, 12)
  footer.writeUInt32LE(centralOffset, 16)
  footer.writeUInt16LE(0, 20)
  return footer
}

export function createZip(entries: ZipEntryInput[]) {
  const chunks: Buffer[] = []
  const central: CentralEntry[] = []
  let offset = 0
  const stamp = dosDateTime()

  for (const item of entries) {
    const data = Buffer.isBuffer(item.data) ? item.data : Buffer.from(item.data, 'utf-8')
    const entry: CentralEntry = {
      name: Buffer.from(normalizeZipPath(item.path), 'utf-8'),
      crc: crc32(data),
      size: data.length,
      offset,
      time: stamp.time,
      date: stamp.date,
    }
    const header = localHeader(entry)
    chunks.push(header, data)
    offset += header.length + data.length
    central.push(entry)
  }

  const centralOffset = offset
  const centralChunks = central.map(centralHeader)
  const centralSize = centralChunks.reduce((sum, chunk) => sum + chunk.length, 0)
  chunks.push(...centralChunks, endOfCentralDirectory(central.length, centralSize, centralOffset))

  return Buffer.concat(chunks)
}
