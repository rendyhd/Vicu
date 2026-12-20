#!/usr/bin/env node
// Deletes the orphaned versions of the Vicu web image on ghcr.io (web-image.yml runs it after
// every publish; run it by hand with --dry-run first).
//
// A multi-arch image is one tagged index plus untagged parts it names: the x64 and arm64 images and
// their build records. Every push to main moves `edge` to a new index, which leaves the previous one
// and its parts without a tag. Those are the orphans: untagged and named by no tagged index. The
// parts of a tagged image are untagged too, so "delete everything untagged" would break every image.
//
//   node scripts/ghcr-cleanup.mjs [--owner rendyhd] [--package vicu-web] [--dry-run]
//
// Needs GH_TOKEN (or a signed-in gh) with delete:packages, or the workflow's GITHUB_TOKEN with
// packages: write. When any tagged index cannot be read, nothing is deleted.

import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** Versions this young are never deleted: a publish running at the same time pushes its parts before its index. */
export const MIN_AGE_MS = 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 30_000

const INDEX_TYPES = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(',')

/** The tags of a package version from the GitHub API. */
export function tagsOf(version) {
  return version?.metadata?.container?.tags ?? []
}

/**
 * The versions to delete: untagged, named by no tagged index, and older than `minAgeMs`.
 * `referenced` is the set of digests the tagged indexes name.
 */
export function orphanVersions(versions, referenced, now = Date.now(), minAgeMs = MIN_AGE_MS) {
  return versions.filter((v) => {
    if (tagsOf(v).length > 0) return false
    if (referenced.has(v.name)) return false
    const updated = Date.parse(v.updated_at)
    const timestamp = Number.isFinite(updated) ? updated : Date.parse(v.created_at)
    return Number.isFinite(timestamp) && now - timestamp >= minAgeMs
  })
}

/** The digests an index names (an image without parts names none). */
export function childDigests(manifest) {
  return (manifest?.manifests ?? []).map((m) => m.digest).filter(Boolean)
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  if (i < 0) return fallback
  const value = process.argv[i + 1]
  if (!value || value.startsWith('--')) throw new Error(`Missing value for --${name}`)
  return value
}

function githubToken() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN
  return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim()
}

async function github(token, method, path) {
  const res = await fetch(`https://api.github.com/${path}`, {
    method,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
  })
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
  return res.status === 204 ? null : res.json()
}

async function allVersions(token, base) {
  const out = []
  for (let page = 1; ; page++) {
    const batch = await github(token, 'GET', `${base}/versions?per_page=100&page=${page}`)
    out.push(...batch)
    if (batch.length < 100) return out
  }
}

async function registryToken(owner, pkg, token) {
  // The registry hands out a pull token for the repository; the GitHub token signs it in, so a
  // private package works too.
  const basic = Buffer.from(`token:${token}`).toString('base64')
  const scope = encodeURIComponent(`repository:${owner}/${pkg}:pull`)
  const res = await fetch(`https://ghcr.io/token?scope=${scope}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Authorization: `Basic ${basic}` },
  })
  if (!res.ok) throw new Error(`ghcr.io token: ${res.status}`)
  return (await res.json()).token
}

async function manifest(owner, pkg, digest, pullToken) {
  const res = await fetch(`https://ghcr.io/v2/${encodeURIComponent(owner)}/${encodeURIComponent(pkg)}/manifests/${encodeURIComponent(digest)}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Authorization: `Bearer ${pullToken}`, Accept: INDEX_TYPES },
  })
  if (!res.ok) throw new Error(`manifest ${digest}: ${res.status}`)
  return res.json()
}

async function main() {
  const owner = arg('owner', 'rendyhd').toLowerCase()
  const pkg = arg('package', 'vicu-web')
  const dryRun = process.argv.includes('--dry-run')
  const token = githubToken()

  const encodedOwner = encodeURIComponent(owner)
  const encodedPkg = encodeURIComponent(pkg)
  const account = await github(token, 'GET', `users/${encodedOwner}`)
  const base = account.type === 'Organization' ? `orgs/${encodedOwner}/packages/container/${encodedPkg}` : `users/${encodedOwner}/packages/container/${encodedPkg}`
  const versions = await allVersions(token, base)
  const tagged = versions.filter((v) => tagsOf(v).length > 0)
  if (tagged.length === 0) throw new Error('No tagged version: refusing to delete anything.')

  const pullToken = await registryToken(owner, pkg, token)
  const referenced = new Set()
  for (const v of tagged) {
    for (const d of childDigests(await manifest(owner, pkg, v.name, pullToken))) referenced.add(d)
  }

  const orphans = orphanVersions(versions, referenced)
  console.log(`${versions.length} versions, ${tagged.length} tagged, ${referenced.size} parts of tagged images, ${orphans.length} orphaned.`)
  for (const v of orphans) {
    console.log(`${dryRun ? 'Would delete' : 'Deleting'} ${v.name} (${v.created_at})`)
    if (!dryRun) await github(token, 'DELETE', `${base}/versions/${v.id}`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
}
