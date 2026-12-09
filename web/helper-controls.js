import {
  Button,
  ButtonGroup,
  Disclosure,
  el,
  StatusText,
  toast,
} from './ds/index.js'
import { bridgeOrigin, publisherVersion } from '../shared/helper-connection.mjs'

import { pairedStatus } from './helper-status.js'

const pairing = 'giraffe.studio.helper'
const fragment = /^#helper=([0-9a-f]{64})$/.exec(location.hash)
if (fragment && location.pathname.replace(/\/$/, '') === '/studio') {
  localStorage.setItem(pairing, fragment[1])
  history.replaceState(history.state, '', location.pathname + location.search)
}

const bytes = (hex) => Uint8Array.from(hex.match(/../g), (v) => parseInt(v, 16))
const downloads = [
  {
    label: 'Mac용 다운로드 · Apple Silicon',
    href: '/downloads/giraffe-publisher-mac.zip?v=' + publisherVersion,
  },
  {
    label: 'Windows용 다운로드 · x64',
    href: '/downloads/giraffe-publisher-windows.exe?v=' + publisherVersion,
  },
]
const platform = () => Number(/Windows/i.test(navigator.userAgent))
let announcedVersion = null
function updateMessage(version) {
  return (
    '도우미 업데이트 필요 · 설치 ' +
    (version ? 'v' + version : '버전 미상') +
    ' / 필요 v' +
    publisherVersion
  )
}
const owner = (kind) => 'giraffe.studio.task.' + kind

export const pairedHelper = () => !!localStorage.getItem(pairing)

export function rememberTask(kind, id) {
  if (id) localStorage.setItem(owner(kind), id)
}

export function pendingTask(kind) {
  return localStorage.getItem(pairing) && localStorage.getItem(owner(kind))
}

export function forgetTask(kind, id) {
  if (localStorage.getItem(owner(kind)) === id)
    localStorage.removeItem(owner(kind))
}

async function post(origin, route, value) {
  const response = await fetch(origin + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    body: JSON.stringify(value),
    signal: AbortSignal.timeout(4500),
  })
  if (!response.ok) throw Error('도우미 연결을 확인하세요.')
  return response.json()
}

// Both panels and background refresh use the same authenticated desktop bridge.
// Browser storage records only jobs the editor initiated here, never a task token.
export function helperControls(kind, onError) {
  let connected = false,
    compatible = false,
    detail,
    checking = null,
    showSetup = false,
    showOptions = false
  async function check(ticket, waiting = false, retry = false) {
    const signature = JSON.stringify([ticket, waiting, retry])
    if (checking) {
      if (checking.signature === signature) return checking.work
      await checking.work
      return check(ticket, waiting, retry)
    }
    const operation = async () => {
      const secret = localStorage.getItem(pairing)
      connected = compatible = false
      detail = null
      if (!secret) return
      const id = ticket && new URL(ticket).pathname.split('/').pop()
      const paired = await pairedStatus(secret, id, post)
      if (!paired) return
      const status = paired.status
      connected = true
      compatible = paired.compatible
      detail = status
      if (!compatible) {
        const message = updateMessage(status.publisherVersion)
        if (announcedVersion !== message) {
          announcedVersion = message
          toast(message, {
            action: {
              label: '최신판 받기',
              onClick: () => location.assign(downloads[platform()].href),
            },
          })
        }
        return
      }
      announcedVersion = null
      if (
        !id ||
        id !== localStorage.getItem(owner(kind)) ||
        (!retry && (status.stage || !waiting))
      )
        return
      const aes = await crypto.subtle.importKey(
        'raw',
        bytes(secret),
        'AES-GCM',
        false,
        ['encrypt'],
      )
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const cipher = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        aes,
        new TextEncoder().encode(ticket),
      )
      const sealed = btoa(String.fromCharCode(...iv, ...new Uint8Array(cipher)))
      detail = {
        ...status,
        error: undefined,
        ...(await post(bridgeOrigin, '/run', { sealed, retry })),
      }
      forgetTask(kind, id)
    }
    const work = operation()
      .catch(() => {
        connected = compatible = false
      })
      .finally(() => {
        if (!connected) showSetup = false
        checking = null
      })
    checking = { signature, work }
    await work
  }
  function panel(ticket, refresh) {
    const installed = !!localStorage.getItem(pairing)
    const id = ticket && new URL(ticket).pathname.split('/').pop()
    const needsUpdate = connected && !compatible
    const windows = platform()
    const reopen = () =>
      Button({ label: '설치한 도우미 열기', href: 'giraffe-studio://open' })
    const setupControls = [
      ButtonGroup({
        label: '도우미 설치와 실행',
        children: [
          Button({ ...downloads[Number(windows)], variant: 'primary' }),
          reopen(),
        ],
      }),
      Disclosure({
        summary: '다른 운영체제용 다운로드',
        open: showOptions,
        onToggle: (open) => {
          showOptions = open
        },
        children: [Button(downloads[Number(!windows)])],
      }),
    ]
    return el(
      'div',
      { class: 'publish-panel' },
      StatusText({
        label: needsUpdate
          ? updateMessage(detail.publisherVersion)
          : connected
            ? Number.isInteger(detail?.bakePercent)
              ? detail.stage + ' · ' + detail.bakePercent + '%'
              : detail?.stage || '이 컴퓨터의 도우미 연결됨'
            : installed
              ? '도우미 연결 대기 중 · 필요 v' + publisherVersion
              : '도우미 연결 · 필요 v' + publisherVersion,
        tone: needsUpdate ? 'warning' : connected ? 'success' : 'neutral',
      }),
      detail?.error && el('small', { role: 'alert' }, detail.error),
      connected &&
        !needsUpdate &&
        ticket &&
        (detail?.error || !detail?.stage) &&
        Button({
          label: detail?.error
            ? '이 작업 다시 시도'
            : '이 컴퓨터에서 이어서 처리',
          onClick: async () => {
            rememberTask(kind, id)
            await check(ticket, false, true)
            await refresh().catch((e) => onError(e.message))
          },
        }),
      !connected &&
        el(
          'small',
          {},
          installed
            ? '도우미를 열고, 브라우저가 이 컴퓨터에 연결할 권한을 요청하면 허용하세요.'
            : windows
              ? '이미 설치했다면 도우미를 여세요. 처음이라면 Windows용 실행 파일을 받아 여세요.'
              : '이미 설치했다면 도우미를 여세요. 처음이라면 Mac용 ZIP을 풀고 Giraffe Studio를 여세요.',
        ),
      needsUpdate &&
        el(
          'small',
          {},
          '아래에서 최신 도우미를 다시 받아 실행한 뒤 연결을 확인하세요.',
        ),
      compatible
        ? Disclosure({
            summary: '도우미 연결 및 다운로드',
            open: showSetup,
            onToggle: (open) => {
              showSetup = open
            },
            children: setupControls,
          })
        : setupControls,
      !compatible &&
        installed &&
        Button({
          label: '연결 확인',
          onClick: async () => {
            await check(ticket)
            await refresh().catch((e) => onError(e.message))
          },
        }),
    )
  }
  return {
    check,
    panel,
    get available() {
      return compatible
    },
    get error() {
      return compatible && detail?.error
    },
    get bakePercent() {
      return compatible ? detail?.bakePercent : undefined
    },
  }
}
