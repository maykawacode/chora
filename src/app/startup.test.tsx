// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { installDomStubs } from '@/test/dom'
import { dispatchMenuAction } from '@/lib/menuActions'
import { useAppStore } from '@/store/appStore'

// Starts the real browser entry (main.tsx) in a simulated DOM and fails on any
// error thrown or logged while starting, or while opening the example study.
// It catches what typecheck and the build cannot: code that breaks only when
// the page actually runs.
// No browser is opened; jsdom lacks layout, so sizes are zero and maps draw
// nothing, which is enough to exercise every component's mount.

const errors: unknown[] = []

beforeAll(async () => {
  installDomStubs()
  vi.spyOn(console, 'error').mockImplementation((...args) => { errors.push(args) })
  window.addEventListener('error', e => errors.push(e.error ?? e.message))

  document.body.innerHTML = '<div id="root"></div>'
  await act(async () => { await import('./main') })
})

// Clearing the page while the DOM still exists lets the Notes editor's mutation
// observer settle before jsdom is torn down.
afterAll(async () => {
  document.body.innerHTML = ''
  await new Promise(resolve => setTimeout(resolve, 0))
  vi.restoreAllMocks()
})

describe('browser startup', () => {
  it('mounts the banner and the start page without errors', async () => {
    await waitFor(() => expect(screen.getByRole('dialog', { name: /^Chora/ })).toBeTruthy())
    expect(screen.getByText('Untitled')).toBeTruthy()
    expect(errors).toEqual([])
  })

  it('opens the example study into Score and the map area without errors', async () => {
    const startPage = screen.getByRole('dialog', { name: /^Chora/ })
    await act(async () => {
      fireEvent.click(within(startPage).getByRole('button', { name: 'Explore example study' }))
    })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Chora/ })).toBeNull())
    expect(screen.getByRole('navigation', { name: 'Score tabs and commands' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Export as SVG…' })).toBeTruthy()
    expect(errors).toEqual([])
  })

  it('asks before New discards unsaved changes, and keeps them on cancel', async () => {
    act(() => { useAppStore.getState().addElement('Extra', '#9d9d53') })
    const count = useAppStore.getState().elements.length

    await act(async () => { dispatchMenuAction('new') })
    expect(await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(useAppStore.getState().elements).toHaveLength(count)

    await act(async () => { dispatchMenuAction('new') })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Discard changes' })) })
    await waitFor(() => expect(useAppStore.getState().elements).toHaveLength(0))
    expect(errors).toEqual([])
  })
})
