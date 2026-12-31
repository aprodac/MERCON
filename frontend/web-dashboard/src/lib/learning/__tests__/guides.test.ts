import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findPart } from '../findPart';
import { FIRST_STEPS, PAGE_GUIDES } from '../guides';
import { HELP_PAGES } from '../learning';

describe('page guides', () => {
  it('has one for every page, and none for a page that is gone', () => {
    expect(Object.keys(PAGE_GUIDES).sort()).toEqual(HELP_PAGES.map((p) => p.id).sort());
  });

  it('sends new people only to pages with a walkthrough', () => {
    for (const { page } of [...FIRST_STEPS.Admin, ...FIRST_STEPS.Operator]) expect(PAGE_GUIDES[page]?.parts?.length, page).toBeGreaterThan(0);
  });
});

describe('finding a button by its name', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 10, height: 10 } as DOMRect);
  });

  it('takes the exact name, then the start, then any mention, and never the walkthrough itself', () => {
    document.body.innerHTML = '<div data-tour><button>Paid</button></div><button>Not Paid 3</button><button id="a">Paid 3</button><span id="t">Paid</span><button id="b">New trip</button><input id="i" placeholder="Search trips">';
    expect(findPart('Paid')?.id).toBe('t');
    document.getElementById('t')!.remove();
    expect(findPart('Paid')?.id).toBe('a');
    expect(findPart('trip')?.id).toBe('b');
    expect(findPart('Search trips')?.id).toBe('i');
    expect(findPart('Refund')).toBeNull();
  });
});
