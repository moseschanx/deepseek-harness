// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BootPage } from '../src/boot-page.ts'

afterEach(() => { vi.useRealTimers(); document.body.innerHTML = '' })

function mount() {
  const el = document.createElement('div')
  document.body.append(el)
  return { el, page: new BootPage(el) }
}

describe('BootPage', () => {
  it('draws the loading skeleton before any plugin state arrives', () => {
    const { el } = mount()
    expect(el.firstElementChild?.getAttribute('data-dsh-boot')).toBe('')
    expect(el.textContent).toContain('HARNESS')
    expect(el.textContent).toContain('Loading plugins…')
  })

  it('keeps loading while entries are active or loading', () => {
    const { el, page } = mount()
    page.setTotal(2)
    const spinner = el.querySelector<HTMLElement>('[data-dsh-boot-spinner]')
    expect(spinner?.style.getPropertyValue('--dsh-boot-arc')).toBe('72deg')
    page.setState('a', 'active')
    expect(spinner?.style.getPropertyValue('--dsh-boot-arc')).toBe('180deg')
    page.setState('b', 'loading')
    expect(el.querySelector('[data-dsh-boot-spinner]')).toBe(spinner)
    page.setState('b', 'active')
    expect(spinner?.style.getPropertyValue('--dsh-boot-arc')).toBe('288deg')
    expect(el.textContent).toContain('Loading plugins…')
    expect(el.textContent).not.toContain('Failed to load plugins')
  })

  it('lists failed entries', () => {
    const { el, page } = mount()
    page.setState('@deepseek-ai/dsh-client-ui-layout', 'failed')
    page.setState('ok', 'active')
    page.setState('@deepseek-ai/dsh-client-ui-tool', 'failed')
    expect(el.textContent).toContain('@deepseek-ai/dsh-client-ui-layout')
    expect(el.textContent).toContain('@deepseek-ai/dsh-client-ui-tool')
    expect(el.textContent).not.toContain('ok')
    expect(el.textContent).not.toContain('Loading plugins…')
  })

  it('shows the complete sweep report', () => {
    const { el, page } = mount()
    const report = 'web boot: 1 entry did not activate\nx: pending (waiting for service: y)'
    page.fail(report)
    page.setState('a', 'active')
    expect(el.textContent).toContain(report)
    expect(el.textContent).not.toContain('Loading plugins…')
  })

  it('shows the progress card only after the quiet period on a slow boot', () => {
    vi.useFakeTimers()
    const { el } = mount()
    const card = el.querySelector<HTMLElement>('[data-dsh-boot-card]')
    expect(card?.hasAttribute('data-dsh-boot-wait')).toBe(true)
    vi.advanceTimersByTime(399)
    expect(card?.hasAttribute('data-dsh-boot-wait')).toBe(true)
    vi.advanceTimersByTime(1)
    expect(card?.hasAttribute('data-dsh-boot-wait')).toBe(false)
  })

  it('shows a failure report immediately while the loading card is still waiting', () => {
    vi.useFakeTimers()
    const { el, page } = mount()
    page.setState('broken', 'failed')
    expect(el.textContent).toContain('Failed to load plugins')
    expect(el.querySelector('[data-dsh-boot-card]')?.hasAttribute('data-dsh-boot-wait')).toBe(false)
  })

  it('cancels its reveal timer on disposal', () => {
    vi.useFakeTimers()
    const { page } = mount()
    expect(vi.getTimerCount()).toBe(1)
    page.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('detaches on disposal', () => {
    const { el, page } = mount()
    page.dispose()
    expect(el.childNodes).toHaveLength(0)
  })
})
