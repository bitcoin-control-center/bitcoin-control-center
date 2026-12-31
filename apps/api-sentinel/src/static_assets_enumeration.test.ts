import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyInstance } from 'fastify'
import { describe, expect, it, onTestFinished } from 'vitest'

async function createServer(serveDotFiles: boolean): Promise<FastifyInstance> {
  const publicDir = await mkdtemp(join(tmpdir(), 'sentinel-static-enumeration-'))
  const server = Fastify()
  onTestFinished(async () => {
    await server.close()
    await rm(publicDir, { recursive: true, force: true })
  })

  const files = {
    'index.html': 'root index',
    'app.js': 'root app',
    'assets/nested/main.js': 'nested asset',
    'docs/index.html': 'docs index',
    'space name/file [1].txt': 'special characters',
    '.hidden': 'hidden file',
    'private/secret.txt': 'ignored file',
  }
  for (const [name, content] of Object.entries(files)) {
    await mkdir(dirname(join(publicDir, name)), { recursive: true })
    await writeFile(join(publicDir, name), content)
  }

  await server.register(fastifyStatic, {
    root: publicDir,
    prefix: '/static/',
    decorateReply: false,
    wildcard: false,
    serveDotFiles,
    dotfiles: serveDotFiles ? 'allow' : 'ignore',
    globIgnore: ['private/**'],
  })
  await server.ready()
  return server
}

describe('static assets enumerated by glob', () => {
  it('serves root, nested, index, and specially named files while excluding hidden and ignored files', async () => {
    const server = await createServer(false)

    const served = [
      ['/static/', 'root index'],
      ['/static/app.js', 'root app'],
      ['/static/assets/nested/main.js', 'nested asset'],
      ['/static/docs/', 'docs index'],
      ['/static/space%20name/file%20%5B1%5D.txt', 'special characters'],
    ] as const
    for (const [url, body] of served) {
      const response = await server.inject({ method: 'GET', url })
      expect(response.statusCode, url).toBe(200)
      expect(response.body, url).toBe(body)
    }

    for (const url of ['/static/.hidden', '/static/private/secret.txt', '/static/missing.js']) {
      const response = await server.inject({ method: 'GET', url })
      expect(response.statusCode, url).toBe(404)
    }
  })

  it('serves hidden files when dot files are enabled', async () => {
    const server = await createServer(true)
    const response = await server.inject({ method: 'GET', url: '/static/.hidden' })
    expect(response.statusCode).toBe(200)
    expect(response.body).toBe('hidden file')
  })
})
