// Just enough of a zip reader to pull a few files out of a Minecraft .jar or
// a resource pack .zip, in the browser. Handles stored and deflated files.

/**
 * @param {ArrayBuffer} buffer  the whole zip file
 * @param {(name: string) => boolean} wanted  which files to extract
 * @returns {Promise<Map<string, Uint8Array>>} file name -> contents
 */
export async function readZip(buffer, wanted) {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    const decoder = new TextDecoder();

    // The end-of-central-directory record is in the last 64 KB or so.
    let end = -1;
    for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
        if (view.getUint32(i, true) === 0x06054b50) {
            end = i;
            break;
        }
    }
    if (end < 0) throw new Error('Not a zip file');

    const count = view.getUint16(end + 10, true);
    let p = view.getUint32(end + 16, true);
    const files = new Map();
    for (let n = 0; n < count; n++) {
        if (view.getUint32(p, true) !== 0x02014b50) break;
        const method = view.getUint16(p + 10, true);
        const compressedSize = view.getUint32(p + 20, true);
        const nameLength = view.getUint16(p + 28, true);
        const extraLength = view.getUint16(p + 30, true);
        const commentLength = view.getUint16(p + 32, true);
        const localHeader = view.getUint32(p + 42, true);
        const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLength));
        p += 46 + nameLength + extraLength + commentLength;
        if (!wanted(name)) continue;

        const dataStart = localHeader + 30 + view.getUint16(localHeader + 26, true) + view.getUint16(localHeader + 28, true);
        const data = bytes.subarray(dataStart, dataStart + compressedSize);
        if (method === 0) {
            files.set(name, data.slice());
        } else if (method === 8) {
            const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
            files.set(name, new Uint8Array(await new Response(stream).arrayBuffer()));
        }
    }
    return files;
}
