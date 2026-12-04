import { describe, expect, it } from 'vitest';
import {
  miniAppCanSubmit,
  stampSubmitCheck,
  withSubmitCheck,
} from '@/utils/miniAppSubmitCheck';

const app = (html: string) => ({ html });

describe('Mini App submit check', () => {
  it.each([
    ['<script>SpartBoard.submit({ items: [] })</script>'],
    ['<script>window.SpartBoard?.submit(result)</script>'],
    ['<script>SpartBoard [ "submit" ](r)</script>'],
    [
      "<script>parent.postMessage({ type: 'SPART_MINIAPP_RESULT' }, '*')</script>",
    ],
    ['<script>const sb = window.SpartBoard; sb.submit(result)</script>'],
    ['<script>window["SpartBoard"].submit(r)</script>'],
    ['<script>SpartBoard?.["submit"](r)</script>'],
    [
      '<script>const { onInit, submit } = window.SpartBoard; submit(r)</script>',
    ],
    [
      "<script>parent.postMessage({ type: 'SPART_MINIAPP_SUBMIT', requestId }, '*')</script>",
    ],
  ])('finds a way to send results in %s', (html) => {
    expect(miniAppCanSubmit(app(html))).toBe(true);
  });

  it.each([
    ['<h1>Explorer</h1><script>rotate()</script>'],
    ['<button data-spart-submit>Submit</button>'],
    ['<script>SpartBoard.onInit(() => {})</script>'],
    ['<form onsubmit="go()"></form><script>form.submit()</script>'],
  ])('finds none in %s', (html) => {
    expect(miniAppCanSubmit(app(html))).toBe(false);
  });

  it('trusts a saved check taken on HTML of the same length', () => {
    const html = '<p>x</p>';
    expect(
      miniAppCanSubmit({
        html,
        submitCheck: { len: html.length, submits: true },
      })
    ).toBe(true);
  });

  it('re-checks when the HTML changed length since the save', () => {
    const stale = {
      html: '<p>new</p>',
      submitCheck: { len: 3, submits: true },
    };
    expect(miniAppCanSubmit(stale)).toBe(false);
    expect(withSubmitCheck(stale).submitCheck).toEqual({
      len: stale.html.length,
      submits: false,
    });
  });

  it('keeps the same object when the saved check is current', () => {
    const current = stampSubmitCheck(app('<p>a</p>'));
    expect(withSubmitCheck(current)).toBe(current);
  });

  it('re-checks on save even when the length is unchanged', () => {
    const html = 'SpartBoard.submit(r)';
    expect(
      stampSubmitCheck({
        html,
        submitCheck: { len: html.length, submits: false },
      }).submitCheck?.submits
    ).toBe(true);
  });
});
