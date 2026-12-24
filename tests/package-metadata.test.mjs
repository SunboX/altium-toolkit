// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Verifies npmjs and GitHub Packages publishing metadata remain compatible.
 */
test('package metadata keeps npm identity and GitHub Packages publishing target', async () => {
    const packageJson = JSON.parse(
        await readFile(resolve(REPO_ROOT, 'package.json'), 'utf8')
    )
    const workflow = await readFile(
        resolve(REPO_ROOT, '.github/workflows/publish-github-packages.yml'),
        'utf8'
    )

    assert.equal(packageJson.name, 'altium-toolkit')
    assert.equal(packageJson.dependencies.three, undefined)
    assert.equal(packageJson.devDependencies.three, '^0.183.2')
    assert.deepEqual(packageJson.repository, {
        type: 'git',
        url: 'git+https://github.com/SunboX/altium-toolkit.git'
    })
    assert.match(workflow, /packages:\s+write/)
    assert.match(workflow, /registry-url: 'https:\/\/npm\.pkg\.github\.com'/)
    assert.match(workflow, /scope: '@sunbox'/)
    assert.match(workflow, /packageJson\.name = '@sunbox\/altium-toolkit'/)
    assert.match(workflow, /registry: 'https:\/\/npm\.pkg\.github\.com'/)
    assert.match(workflow, /NODE_AUTH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/)
})

/**
 * The workflow publishes without anyone confirming it, so a release has to pass
 * the tests first, and nothing may be published from a branch.
 */
test('releases reach npm only tested and only from a version tag', async () => {
    const workflow = await readFile(
        resolve(REPO_ROOT, '.github/workflows/publish.yml'),
        'utf8'
    )
    const [testPart, publishPart] = workflow.split(/^ {4}publish:$/m)

    assert.match(testPart, /^ {4}release:\n {8}types: \[published\]$/m)
    assert.match(testPart, /^ {4}cancel-in-progress: false\n {4}queue: max$/m)
    assert.match(testPart, /^ {14}run: npm test$/m)
    assert.doesNotMatch(testPart, /id-token/)
    assert.match(publishPart, /^ {8}needs: test$/m)
    assert.match(publishPart, /^ {8}if: github\.ref_type == 'tag'$/m)
    assert.match(publishPart, /^ {12}id-token: write$/m)
    assert.match(
        publishPart,
        /const expected = 'v' \+ pkg\.version.*process\.exit\(1\)/
    )
    assert.match(publishPart, /^ {18}fetch-depth: 0$/m)
    assert.match(
        publishPart,
        /!= "\$\(git tag --list 'v\*' --sort=-version:refname \| head -n 1\)" \]; then\n {22}OPTIONS=\(--tag older\)$/m
    )
    assert.match(
        publishPart,
        /^ {18}if ! npm publish "\$\{OPTIONS\[@\]\}"; then$/m
    )
    assert.doesNotMatch(workflow, /secrets\./)
})
