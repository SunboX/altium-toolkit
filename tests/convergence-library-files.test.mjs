import assert from 'node:assert/strict'
import test from 'node:test'
import { AltiumCompoundFileWriter } from '../src/convergence/AltiumCompoundFileWriter.mjs'
import { AltiumLibraryNames } from '../src/convergence/AltiumLibraryNames.mjs'
import { AltiumLibraryText } from '../src/convergence/AltiumLibraryText.mjs'
import { AltiumLibraryReader } from './helpers/AltiumLibraryReader.mjs'

/**
 * Builds bytes that tell streams apart.
 * @param {number} length Number of bytes.
 * @param {number} seed First value.
 * @returns {Uint8Array}
 */
function sampleBytes(length, seed) {
    return Uint8Array.from(
        { length },
        (_, index) => (index * 31 + (index >> 8) + seed) & 0xff
    )
}

/**
 * Reads the entries of the directory with their links.
 * @param {Uint8Array} file Compound file.
 * @returns {{ name: string, type: number, color: number, left: number, right: number, child: number, start: number, size: number }[]}
 */
function directory(file) {
    const view = AltiumLibraryReader.view(file)
    const entries = []
    // The writer lays out the directory without gaps.
    const start = (view.getUint32(48, true) + 1) * 512
    for (let at = start; at < file.length; at += 128) {
        const length = view.getUint16(at + 64, true)
        if (!length || file[at + 66] === 0) break
        entries.push({
            name: new TextDecoder('utf-16le').decode(
                file.subarray(at, at + length - 2)
            ),
            type: file[at + 66],
            color: file[at + 67],
            left: view.getUint32(at + 68, true),
            right: view.getUint32(at + 72, true),
            child: view.getUint32(at + 76, true),
            start: view.getUint32(at + 116, true),
            size: view.getUint32(at + 120, true)
        })
    }
    return entries
}

test('compound files give back streams of every size', () => {
    const sizes = [0, 1, 63, 64, 65, 511, 512, 513, 4095, 4096, 4097, 70000]
    const streams = new Map(
        sizes.map((size, index) => [
            (index % 2 ? 'Folder/' : '') + 'Stream' + size,
            sampleBytes(size, index)
        ])
    )
    const read = AltiumLibraryReader.streams(
        AltiumCompoundFileWriter.write(streams)
    )

    assert.deepEqual([...read.keys()].sort(), [...streams.keys()].sort())
    for (const [name, bytes] of streams) {
        assert.deepEqual([...read.get(name)], [...bytes], name)
    }
})

test('compound files keep small streams in the mini stream', () => {
    const file = AltiumCompoundFileWriter.write(
        new Map([
            ['Small', sampleBytes(4095, 1)],
            ['Large', sampleBytes(4096, 2)]
        ])
    )
    const entries = directory(file)
    const [root, large, small] = ['Root Entry', 'Large', 'Small'].map((name) =>
        entries.find((entry) => entry.name === name)
    )
    const view = AltiumLibraryReader.view(file)

    assert.equal(view.getUint32(56, true), 4096)
    assert.equal(view.getUint32(64, true), 1)
    assert.equal(root.type, 5)
    assert.equal(root.size, 4096)
    assert.equal(small.start, 0)
    assert.deepEqual(
        [
            ...file.subarray(
                (large.start + 1) * 512,
                (large.start + 1) * 512 + 9
            )
        ],
        [...sampleBytes(9, 2)]
    )
    assert.equal(file.length % 512, 0)
})

test('compound files order each storage as a balanced red-black tree', () => {
    const names = Array.from({ length: 21 }, (_, index) =>
        'x'.repeat((index % 5) + 1).concat(String.fromCharCode(65 + index))
    )
    const file = AltiumCompoundFileWriter.write(
        new Map(names.map((name) => ['Folder/' + name, sampleBytes(3, 0)]))
    )
    const entries = directory(file)
    const none = 0xffffffff
    const order = []

    /**
     * Walks a branch in order and checks its colors.
     * @param {number} id Entry at the top of the branch.
     * @param {number} parentColor Color of the entry above.
     * @returns {number} Black entries on every way down.
     */
    const walk = (id, parentColor) => {
        if (id === none) return 1
        const entry = entries[id]
        assert.ok(entry.color === 1 || parentColor === 1, 'two red in a row')
        const left = walk(entry.left, entry.color)
        order.push(entry.name)
        const right = walk(entry.right, entry.color)
        assert.equal(left, right, 'ways down differ')
        return left + entry.color
    }
    walk(entries.find(({ name }) => name === 'Folder').child, 1)

    // Shorter names come first, and names of one length by their capitals.
    const expected = [...names].sort(
        (a, b) =>
            a.length - b.length || (a.toUpperCase() < b.toUpperCase() ? -1 : 1)
    )
    assert.deepEqual(order, expected)
})

test('compound files list more tables than their header has room for', () => {
    // The header names 109 tables, which cover about 7 MB.
    const bytes = sampleBytes(7_400_000, 5)
    const file = AltiumCompoundFileWriter.write(new Map([['Model', bytes]]))
    const view = AltiumLibraryReader.view(file)

    assert.ok(view.getUint32(44, true) > 109)
    assert.equal(view.getUint32(72, true), 1)
    assert.ok(
        Buffer.from(AltiumLibraryReader.streams(file).get('Model')).equals(
            Buffer.from(bytes)
        )
    )
})

test('library names differ and fit into storages', () => {
    const long = 'A_NAME_WITH_MORE_THAN_THIRTY_ONE_CHARACTERS'
    const names = AltiumLibraryNames.assign([
        'Part/A',
        'Part_A',
        'part/a',
        long + '_1',
        long + '_2',
        '',
        'Storage',
        'With|bar'
    ])

    assert.deepEqual(
        names.map(({ name }) => name),
        [
            'Part/A',
            'Part_A',
            'part/a_2',
            long + '_1',
            long + '_2',
            'Component',
            'Storage',
            'With bar'
        ]
    )
    const storages = names.map(({ storage }) => storage.toUpperCase())
    assert.equal(new Set(storages).size, names.length)
    assert.ok(!storages.includes('STORAGE'))
    for (const { storage } of names) {
        assert.ok(storage.length <= 31)
        assert.doesNotMatch(storage, /[/\\:!]/u)
    }
})

test('library identifiers stay the same for the same part', () => {
    assert.equal(
        AltiumLibraryNames.uniqueId('Part'),
        AltiumLibraryNames.uniqueId('Part')
    )
    assert.match(AltiumLibraryNames.uniqueId('Part'), /^[A-Z]{8}$/u)
    assert.notEqual(
        AltiumLibraryNames.uniqueId('Part'),
        AltiumLibraryNames.uniqueId('Part2')
    )
    assert.match(
        AltiumLibraryNames.guid('Part'),
        /^\{[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}\}$/u
    )
})

test('library records state other characters in UTF-8 besides', () => {
    const read = (fields) =>
        new TextDecoder().decode(AltiumLibraryText.record(fields))

    assert.equal(
        read({ A: 1, B: '', C: undefined, D: true, E: false, F: 0 }),
        '|A=1|D=T|E=F|F=0'
    )
    assert.equal(read({ A: '10 Ω' }), '|%UTF8%A=10 Ω|||A=10 ?')
    assert.deepEqual([...AltiumLibraryText.bytes('ä€µ')], [0xe4, 0x80, 0xb5])
    // A bar would end the field.
    assert.equal(
        AltiumLibraryReader.text(AltiumLibraryText.record({ A: 'x|y\nz' })),
        '|A=x¦y z'
    )
})
