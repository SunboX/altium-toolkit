// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SvgElementEditor } from '../src/convergence/SvgElementEditor.mjs'

const MARKED = ' data-id="mark-'

test('the tags that hold an attribute are replaced', () => {
    const markup =
        '<svg><path class="a" data-id="mark-0" d="M 0 0"/><g data-id="1">' +
        '<path data-id="mark-1"/><path data-id="mark-12">text</path></g>' +
        '<path data-id="other mark-2"/></svg>'
    const tags = []

    assert.equal(
        SvgElementEditor.replace(markup, MARKED, (tag) => {
            tags.push(tag)
            return `<new-${tags.length}/>`
        }),
        '<svg><new-1/><g data-id="1"><new-2/><new-3/>text</path></g>' +
            '<path data-id="other mark-2"/></svg>'
    )
    assert.deepEqual(tags, [
        '<path class="a" data-id="mark-0" d="M 0 0"/>',
        '<path data-id="mark-1"/>',
        '<path data-id="mark-12">'
    ])
})

test('tags at both ends of the markup are replaced', () => {
    const tag = '<path data-id="mark-0"/>'

    assert.equal(
        SvgElementEditor.replace(tag + tag, MARKED, () => ''),
        ''
    )
    assert.equal(
        SvgElementEditor.replace(tag + ' ' + tag, MARKED, () => '<g/>'),
        '<g/> <g/>'
    )
})

/**
 * Verifies the new text is taken as it is: neither are dollar signs read as
 * the patterns of a replacement, nor is the new tag edited once more.
 */
test('new tags are neither read nor edited again', () => {
    const names = ['$1', '$&', "$'", '$`', '$$']
    const markup = names
        .map((_, index) => `<path data-id="mark-${index}"/>`)
        .join('')
    let count = 0

    assert.equal(
        SvgElementEditor.replace(markup, MARKED, (tag) => {
            return tag + `<path data-id="mark-${names[count++]}"/>`
        }),
        names
            .map(
                (name, index) =>
                    `<path data-id="mark-${index}"/><path data-id="mark-${name}"/>`
            )
            .join('')
    )
    assert.equal(count, names.length)
})

test('markup without the attribute stays as it is', () => {
    for (const markup of ['', '<svg></svg>', '<path data-id="other"/>']) {
        assert.equal(
            SvgElementEditor.replace(markup, MARKED, () => assert.fail()),
            markup
        )
    }
})
