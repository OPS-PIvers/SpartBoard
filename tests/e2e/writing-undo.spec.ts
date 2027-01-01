import { test, expect, type Page } from '@playwright/test';

const editorOf = (page: Page) =>
  page.getByRole('textbox', { name: 'Your response' });

const press = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();

const expectWriting = async (page: Page, html: string) => {
  await expect
    .poll(() => editorOf(page).evaluate((el) => el.innerHTML))
    .toBe(html);
  await expect(page.getByTestId('writing-saved')).toHaveText(html);
};

const TWO = '<p>first line</p><p>second line</p>';

test.describe('undo in the Writing editor', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/writing-dev?shot');
    await editorOf(page).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('first line');
    await page.keyboard.press('Enter');
    await page.keyboard.type('second line');
    await expectWriting(page, TWO);
  });

  for (const [button, after] of [
    ['Heading', '<p>first line</p><h2>second line</h2>'],
    [
      'Increase indent',
      '<p>first line</p><blockquote><p>second line</p></blockquote>',
    ],
  ]) {
    test(`${button} undoes and comes back`, async ({ page }) => {
      await press(page, button);
      await expectWriting(page, after);
      await page.keyboard.press('ControlOrMeta+z');
      await expectWriting(page, TWO);
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('ControlOrMeta+z');
        const text = await editorOf(page).innerText();
        expect(text.match(/first line/g)?.length ?? 0).toBeLessThan(2);
        expect(text.match(/second line/g)?.length ?? 0).toBeLessThan(2);
      }
      for (let i = 0; i < 8; i++)
        await page.keyboard.press('ControlOrMeta+Shift+z');
      await expectWriting(page, after);
    });
  }

  test('Enter then Heading undoes one step at a time', async ({ page }) => {
    await page.keyboard.press('Enter');
    await press(page, 'Heading');
    await expectWriting(page, `${TWO}<h2><br></h2>`);
    await page.keyboard.press('ControlOrMeta+z');
    await expectWriting(page, `${TWO}<p><br></p>`);
    await page.keyboard.press('ControlOrMeta+z');
    await expectWriting(page, TWO);
    await page.keyboard.type(' more');
    await expectWriting(page, '<p>first line</p><p>second line more</p>');
    await page.keyboard.press('ControlOrMeta+z');
    await expectWriting(page, TWO);
  });

  test('typing over selected words can be undone', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('x');
    await expect(editorOf(page)).toHaveText('x');
    await page.keyboard.press('ControlOrMeta+z');
    await expectWriting(page, TWO);

    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' again');
    await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft');
    await page.keyboard.type('now');
    await expectWriting(page, '<p>first line</p><p>second line now</p>');
    await page.keyboard.press('ControlOrMeta+z');
    await expectWriting(page, '<p>first line</p><p>second line again</p>');
  });

  test('moving the caret or pasting starts a new undo step', async ({
    page,
  }) => {
    await page.keyboard.type(' end');
    await page.keyboard.press('Home');
    await page.keyboard.type('A');
    await page.keyboard.press('ControlOrMeta+z');
    await expectWriting(page, '<p>first line</p><p>second line end</p>');

    await page.keyboard.press('End');
    await page.keyboard.type(' typed');
    await page.evaluate(() =>
      document.execCommand('insertText', false, ' pasted')
    );
    await page.keyboard.type('!');
    await page.keyboard.press('ControlOrMeta+z');
    await expectWriting(
      page,
      '<p>first line</p><p>second line end typed pasted</p>'
    );
    await page.keyboard.press('ControlOrMeta+z');
    await expectWriting(page, '<p>first line</p><p>second line end typed</p>');
  });

  test('undo brings the changed line into view', async ({ page }) => {
    for (let i = 0; i < 30; i++) await page.keyboard.press('Enter');
    await page.keyboard.type('last');
    await editorOf(page).evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(() => editorOf(page).evaluate((el) => el.scrollTop))
      .toBeGreaterThan(100);
  });

  test('a composed word is one undo step', async ({ page }) => {
    const ime = await page.context().newCDPSession(page);
    const compose = async (word: string) => {
      for (let i = 1; i <= word.length; i++)
        await ime.send('Input.imeSetComposition', {
          text: word.slice(0, i),
          selectionStart: i,
          selectionEnd: i,
        });
      await ime.send('Input.insertText', { text: word });
    };
    await page.keyboard.type(' ');
    await compose('hello');
    await expect(editorOf(page)).toContainText('second line hello');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editorOf(page)).not.toContainText('line h');
    await expect(editorOf(page)).toContainText('second line');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(editorOf(page)).toContainText('second line hello');

    await page.keyboard.press('ControlOrMeta+a');
    await compose('bye');
    await expect(editorOf(page)).toHaveText('bye');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editorOf(page)).toContainText('second line hello');
  });

  test('redo returns to the edit after the caret moved away', async ({
    page,
  }) => {
    for (let i = 0; i < 30; i++) await page.keyboard.press('Enter');
    await page.keyboard.type('last');
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editorOf(page)).not.toContainText('last');
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(editorOf(page)).toContainText('last');
    await expect
      .poll(() => editorOf(page).evaluate((el) => el.scrollTop))
      .toBeGreaterThan(100);
  });
});
