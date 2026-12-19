// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// Name, width and height of the standard formats in the order of their
// stored numbers, lying on their long side.
const FORMATS = [
    ['A4', 1150, 760],
    ['A3', 1550, 1110],
    ['A2', 2230, 1570],
    ['A1', 3150, 2230],
    ['A0', 4460, 3150],
    ['A', 950, 750],
    ['B', 1500, 950],
    ['C', 2000, 1500],
    ['D', 3200, 2000],
    ['E', 4200, 3200],
    ['Letter', 1100, 850],
    ['Legal', 1400, 850],
    ['Tabloid', 1700, 1100],
    ['OrCAD A', 990, 790],
    ['OrCAD B', 1540, 990],
    ['OrCAD C', 2060, 1560],
    ['OrCAD D', 3260, 2060],
    ['OrCAD E', 4280, 3280]
]
// The custom size that a fake record stores, with its own frame.
const CUSTOM_SIZE =
    '|CustomX=1500|CustomY=950|CustomXZones=6|CustomYZones=4' +
    '|CustomMarginWidth=20'

/**
 * Builds fake sheet records and lists the sizes that sheets of the standard
 * formats have.
 */
export class SchematicStandardSheetTestFactory {
    /**
     * Lists the standard formats.
     * @returns {{ style: number, paperSize: string, width: number, height: number }[]}
     */
    static get formats() {
        return FORMATS.map(([paperSize, width, height], style) => ({
            style,
            paperSize,
            width,
            height
        }))
    }

    /**
     * Builds one fake sheet record. Like a native file it stores a custom
     * size of 1500 by 950 units with its own frame under every format.
     * @param {string} [fields] Further fields such as the number of the format.
     * @param {string} [customSize] Fields to store in place of that custom size.
     * @returns {string}
     */
    static record(fields = '', customSize = CUSTOM_SIZE) {
        return (
            '|RECORD=31|FontIdCount=1|Size1=10|FontName1=Times New Roman' +
            '|Bold1=F|Rotation1=0' +
            fields +
            '|SnapGridSize=10|VisibleGridSize=10' +
            customSize
        )
    }

    /**
     * Builds the bytes of a schematic that is stored as plain text.
     * @param {string[]} records Records from the sheet on.
     * @returns {ArrayBuffer}
     */
    static textDocument(records) {
        return new TextEncoder().encode(
            ['|HEADER=Schematic Document', ...records].join('\r\n')
        ).buffer
    }
}
