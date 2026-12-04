const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);

function installCaptionSubstitute() {
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    value: async () => {
      window.microphoneRequests += 1;
      const microphone = { readyState: 'live', stop() { this.readyState = 'ended'; } };
      window.captionMicrophones.push(microphone);
      return { getTracks: () => [microphone] };
    },
  });
  window.microphoneRequests = 0;
  window.captionMicrophones = [];
  window.captionSessions = [];
  window.sentQuestions = [];
  window.__wetrendsAvatarSubstitute = (callbacks, { attemptId }) => {
    let sessionId = null;
    let audioContext;
    let stream;
    let timer;
    return {
      async start(video) {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        const footage = canvas.getContext('2d');
        const paint = () => {
          footage.fillStyle = '#f5e9c7';
          footage.fillRect(0, 0, 32, 64);
          footage.fillStyle = '#282031';
          footage.fillRect(32, 0, 32, 64);
        };
        paint();
        timer = setInterval(paint, 50);
        stream = canvas.captureStream(20);
        audioContext = new AudioContext();
        const output = audioContext.createMediaStreamDestination();
        stream.addTrack(output.stream.getAudioTracks()[0]);
        video.srcObject = stream;
        sessionId = attemptId;
        window.captionSessions.push(callbacks);
        callbacks.onSessionId(sessionId);
        callbacks.onReady(sessionId);
      },
      getSessionId: () => sessionId,
      sendUserMessage(text) {
        if (window.rejectNextQuestion) {
          window.rejectNextQuestion = false;
          throw new Error('Voice session is unavailable');
        }
        window.sentQuestions.push({ sessionId, text, timestamp: new Date().toISOString() });
      },
      async stop() {
        clearInterval(timer);
        stream.getTracks().forEach((track) => track.stop());
        await audioContext.close();
      },
    };
  };
}

async function emitCaption(page, event, session = 0) {
  await page.evaluate(({ caption, index }) => {
    const callbacks = window.captionSessions[index];
    if (caption.role === 'user' && caption.correlationId && caption.correlationId !== 'unknown') {
      callbacks.onUserTurn(caption.correlationId, 'user-message');
    }
    callbacks.onCaption(caption);
  }, {
    caption: { endOfSpeech: false, interrupted: false, ...event },
    index: session,
  });
}

function lookUpResources(page, correlationId, questionIndex = -1) {
  return page.evaluate(({ id, index }) => {
    const { sessionId, text, timestamp } = window.sentQuestions.at(index);
    return window.captionSessions.at(-1).findPublicResources({
      sessionId, correlationId: id, toolCallId: `caption-tool-${id}`,
      query: text, candidateResourceIds: ['case:nopeca'],
    }, timestamp);
  }, { id: correlationId, index: questionIndex });
}

function startSpeaking(page, correlationId) {
  return page.evaluate((id) => window.captionSessions[0].onUserTurn(id, 'speech-start'), correlationId);
}

async function openGuide(browser, viewport) {
  const mobile = viewport.width < 768;
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
  await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(installCaptionSubstitute);
  assert.equal((await page.goto(origin)).status(), 200);
  await page.getByRole('button', { name: 'Decline', exact: true }).click();
  const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
  const start = guide.getByRole('button', { name: 'Talk To Your Guide', exact: true });
  const close = guide.getByRole('button', { name: 'Close voice guide' });
  assert.equal(await guide.getByRole('textbox', { name: 'Type a question' }).count(), 0);
  await start.click();
  await close.waitFor({ timeout: 10_000 });
  const captions = guide.getByRole('region', { name: 'Live captions' });
  return { page, guide, captions, close, start };
}

function settleScroll(page) {
  return page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function assertCaption(page, captions, words) {
  await settleScroll(page);
  assert.equal(await captions.getByText(words, { exact: true }).isVisible(), true, await captions.textContent());
}

async function firstAnalyticsChoiceKeepsTheHeroAndVoiceSession(browser) {
  const scenarios = [
    { viewport: { width: 1440, height: 900 }, inputMethod: 'pointer' },
    { viewport: { width: 390, height: 844 }, inputMethod: 'keyboard' },
    { viewport: { width: 320, height: 568 }, inputMethod: 'touch' },
  ];
  for (const { viewport, inputMethod } of scenarios) {
    for (const choice of ['Allow analytics', 'Decline']) {
      const mobile = viewport.width < 768;
      const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
      try {
        await page.route('**/*', (route) => {
          const target = new URL(route.request().url());
          return target.origin === origin && !target.pathname.startsWith('/ingest/') ? route.continue() : route.abort();
        });
        await page.addInitScript(installCaptionSubstitute);
        assert.equal((await page.goto(origin)).status(), 200);
        const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
        const title = page.getByRole('heading', { level: 1 });
        const close = guide.getByRole('button', { name: 'Close voice guide' });
        const input = guide.getByRole('textbox', { name: 'Type a question' });
        const video = guide.locator('video');
        const captions = guide.getByRole('region', { name: 'Live captions' });
        const notice = page.getByRole('complementary', { name: 'Analytics preference' });
        const option = notice.getByRole('button', { name: choice, exact: true });
        await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
        await close.waitFor();
        await page.waitForFunction((player) => player.videoWidth > 0, await video.elementHandle());
        await emitCaption(page, { role: 'persona', id: 'before-choice', content: 'The same voice conversation continues.' });
        await captions.getByText('The same voice conversation continues.', { exact: true }).waitFor();
        await input.fill('An unsent question');
        await option.scrollIntoViewIfNeeded();
        if (inputMethod === 'keyboard') {
          await notice.getByRole('link', { name: 'Privacy & cookies' }).focus();
          await page.keyboard.press('Tab');
          if (choice === 'Allow analytics') await page.keyboard.press('Tab');
          assert.equal(await option.evaluate((button) => button === document.activeElement), true);
        }
        await page.evaluate(() => document.fonts.ready);
        await settleScroll(page);

        const label = `${choice} at ${viewport.width}px`;
        if (mobile) {
          const optionSize = await option.boundingBox();
          assert.ok(optionSize.width >= 44 && optionSize.height >= 44, `${label} has a full touch target`);
          const avatarBox = await guide.boundingBox();
          const noticeBox = await notice.boundingBox();
          assert.ok(noticeBox.y >= avatarBox.y + avatarBox.height || avatarBox.y >= noticeBox.y + noticeBox.height,
            `${label} leaves the notice and guide separate: ${JSON.stringify({ avatarBox, noticeBox })}`);
          const isClear = await option.evaluate((button) => {
            const { x, y, width, height } = button.getBoundingClientRect();
            return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
          });
          assert.ok(isClear, `${label} keeps the analytics choice clear of other controls`);
        }
        const before = await page.evaluate(({ heading, avatar, player, button }) => {
          const bounds = (element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return [x, y, width, height];
          };
          const sample = () => [scrollY, ...bounds(heading), ...bounds(avatar)];
          const frames = [];
          const probe = window.firstAnalyticsChoice = { document, player, stream: player.srcObject, frames };
          button.addEventListener('click', () => {
            const started = performance.now();
            const capture = () => {
              frames.push(sample());
              if (performance.now() - started < 400) requestAnimationFrame(capture);
              else probe.finished = true;
            };
            requestAnimationFrame(capture);
          }, { once: true });
          return sample();
        }, { heading: await title.elementHandle(), avatar: await guide.elementHandle(),
          player: await video.elementHandle(), button: await option.elementHandle() });

        if (inputMethod === 'keyboard') await page.keyboard.press('Enter');
        else if (inputMethod === 'touch') await option.tap();
        else await option.click();
        await notice.waitFor({ state: 'hidden' });
        await page.waitForFunction(() => window.firstAnalyticsChoice?.finished);
        const frames = await page.evaluate(() => window.firstAnalyticsChoice.frames);
        for (const frame of frames) {
          assert.ok(frame.every((value, index) => Math.abs(value - before[index]) < 2),
            `${label} keeps scroll, title and Avatar stable: ${before} → ${frame}`);
        }
        assert.equal(await page.getByRole('button', { name: 'Privacy choices' })
          .evaluate((button) => button === document.activeElement), true, `${label} leaves an operable focus target`);
        assert.equal(await video.evaluate((player) => {
          const { document: previousDocument, player: previousPlayer, stream } = window.firstAnalyticsChoice;
          return document === previousDocument && player === previousPlayer && player.srcObject === stream &&
            stream.getAudioTracks()[0]?.readyState === 'live' && window.captionSessions.length === 1;
        }), true, `${label} preserves the document, player, audio stream and Voice session`);
        assert.equal(await input.inputValue(), 'An unsent question');
        assert.equal(await captions.getByText('The same voice conversation continues.', { exact: true }).isVisible(), true);
        await emitCaption(page, { role: 'persona', id: 'before-choice', content: ' Still here.' });
        await captions.getByText('The same voice conversation continues. Still here.', { exact: true }).waitFor();
        await guide.getByRole('button', { name: 'Send', exact: true }).click();
        await page.waitForFunction(() => window.sentQuestions[0]?.text === 'An unsent question');
        await close.click();
        await guide.getByText('Voice conversation ended.').waitFor();
        console.log(`PASS first ${label} preserves the Hero, focus and Voice session`);
      } finally {
        await page.close();
      }
    }
  }
}

async function sampleCaptionBackdrop(page, captions) {
  const { x, y, width } = await captions.boundingBox();
  // The top inset leaves a row of footage clear of caption glyphs.
  const strip = await page.screenshot({
    clip: { x: Math.ceil(x), y: Math.ceil(y) + 1, width: Math.floor(width) - 1, height: 1 },
    scale: 'css',
  });
  return page.evaluate(async (png) => {
    const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return [0.25, 0.75].map((position) => (
      Array.from(context.getImageData(Math.floor(canvas.width * position), 0, 1, 1).data.slice(0, 3))
    ));
  }, strip.toString('base64'));
}

async function visitorSendsFromTheVideo(browser) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 568 }, { width: 390, height: 844 }]) {
    const { page, guide, captions, close } = await openGuide(browser, viewport);
    try {
      const input = guide.getByRole('textbox', { name: 'Type a question' });
      const send = guide.getByRole('button', { name: 'Send', exact: true });
      const video = guide.locator('video');
      const readyStatus = guide.getByRole('status').filter({ hasText: 'Ready. Ask a question in English.' });
      assert.equal(await readyStatus.count(), 1, 'Ready remains available as an accessibility status');
      assert.equal(await readyStatus.evaluate((status) => {
        const { width, height } = status.getBoundingClientRect();
        return width <= 1 && height <= 1 && getComputedStyle(status).overflow === 'hidden';
      }), true, 'Ready is visually hidden before the first caption');
      await page.evaluate(() => document.fonts.ready);
      await settleScroll(page);
      const media = await video.boundingBox();
      assert.equal(await video.count(), 1);
      const assertInVideo = async (locator, label) => {
        const box = await locator.boundingBox();
        assert.ok(box.x >= media.x && box.y >= media.y && box.x + box.width <= media.x + media.width
          && box.y + box.height <= media.y + media.height, `${label} is within the video at ${viewport.width}px`);
      };
      await assertInVideo(input, 'Type a question');
      await assertInVideo(send, 'Send');
      await assertInVideo(close, 'Close voice guide');
      await assertInVideo(captions, 'Live captions');

      const question = 'Could you show me an education website?';
      await input.fill(question);
      await send.click();
      await captions.getByText(question, { exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.sentQuestions.map(({ text }) => text)), [question]);
      await close.click();
      await input.waitFor({ state: 'hidden' });
    } finally {
      await page.close();
    }
  }
  console.log('PASS the video contains Live captions, the editable question, Send and Close on desktop and mobile');
}

async function stableCaptions(browser) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { page, guide, captions, close } = await openGuide(browser, viewport);
    try {
      const input = guide.getByRole('textbox', { name: 'Type a question' });
      const send = guide.getByRole('button', { name: 'Send', exact: true });
      await captions.waitFor({ timeout: 3_000 });
      await page.evaluate(() => document.fonts.ready);
      await guide.locator('video').evaluate((video) => new Promise((resolve) => video.requestVideoFrameCallback(resolve)));
      await input.fill('Could you share an example?');
      await settleScroll(page);
      const controls = [captions, input, send, close, guide];
      const getBounds = () => Promise.all(controls.map((control) => control.boundingBox()));
      const bounds = await getBounds();
      const initialBackdrop = await sampleCaptionBackdrop(page, captions);
      assert.ok(initialBackdrop[0][0] - initialBackdrop[1][0] > 60, 'The video has bright and dark footage behind the captions');
      const assertStable = async () => {
        await settleScroll(page);
        assert.deepEqual(await getBounds(), bounds);
        assert.equal(await input.evaluate((field) => document.activeElement === field), true);
        const backdrop = await sampleCaptionBackdrop(page, captions);
        assert.ok(backdrop.every((pixel, side) => pixel.every((channel, index) => (
          Math.abs(channel - initialBackdrop[side][index]) < 24
        ))), `Bright and dark video remain visible through Live captions: ${initialBackdrop} → ${backdrop}`);
      };

      await startSpeaking(page, 'design-question');
      await emitCaption(page, {
        role: 'user', id: 'visitor-1', correlationId: 'design-question', content: 'Do you design education websites?',
      });
      await captions.getByText('You', { exact: true }).waitFor();
      await captions.getByText('Do you design education websites?', { exact: true }).waitFor();
      await assertStable();

      const firstAnswer = { role: 'persona', id: 'guide-1', correlationId: 'design-question', utteranceId: 'answer-1' };
      await emitCaption(page, { ...firstAnswer, content: 'Yes,' });
      await captions.getByText('Guide', { exact: true }).waitFor();
      await captions.getByText('Yes,', { exact: true }).waitFor();
      const latestWords = 'The latest words.';
      const longCaption = ' WeTrends designs websites for education clients and offers services across website design, content, and development.'.repeat(4) + ' ' + latestWords;
      await emitCaption(page, { ...firstAnswer, content: longCaption });
      const words = captions.getByText('Yes,' + longCaption, { exact: true });
      await words.waitFor();
      await assertStable();
      assert.equal(await words.evaluate((element, tail) => {
        const text = element.firstChild;
        const range = document.createRange();
        range.setStart(text, text.length - tail.length);
        range.setEnd(text, text.length);
        const newestText = range.getBoundingClientRect();
        const viewport = element.parentElement.getBoundingClientRect();
        return newestText.top >= viewport.top && newestText.bottom <= viewport.bottom;
      }, latestWords), true);

      const continuation = { ...firstAnswer, utteranceId: 'answer-2' };
      await emitCaption(page, { ...continuation, content: 'Here is an example.' });
      await captions.getByText('Here is an example.', { exact: true }).waitFor();
      assert.equal(await captions.getByText('You', { exact: true }).count(), 0);
      assert.equal(await captions.getByText('Yes,', { exact: false }).count(), 0);
      await emitCaption(page, { ...continuation, content: '', endOfSpeech: true });
      await assertStable();
      assert.equal(await captions.getByText('Here is an example.', { exact: true }).isVisible(), true);

      await input.press('Enter');
      await captions.getByText('You', { exact: true }).waitFor();
      await captions.getByText('Could you share an example?', { exact: true }).waitFor();
      await assertStable();
      await close.click();
    } finally {
      await page.close();
    }
  }
  console.log('PASS voice and typed Live captions keep the video visible and controls stable on desktop and mobile');
}

async function visitorSwitchesBetweenSpeechAndText(browser) {
  const { page, guide, captions, close } = await openGuide(browser, { width: 1440, height: 900 });
  try {
    const input = guide.getByRole('textbox', { name: 'Type a question' });
    const send = guide.getByRole('button', { name: 'Send', exact: true });
    await input.waitFor({ timeout: 3_000 });
    await startSpeaking(page, 'services-question');
    await emitCaption(page, {
      role: 'user', id: 'voice-1', correlationId: 'services-question', content: 'What does WeTrends do?',
    });
    await captions.getByText('What does WeTrends do?', { exact: true }).waitFor();
    await captions.getByText('You', { exact: true }).waitFor();
    await emitCaption(page, {
      role: 'persona', id: 'answer-1', correlationId: 'services-question', content: 'We design websites.',
    });
    await captions.getByText('We design websites.', { exact: true }).waitFor();

    await input.fill('   ');
    await input.press('Enter');
    assert.equal(await page.evaluate(() => window.sentQuestions.length), 0);
    const question = 'What about education websites?';
    await input.fill(`  ${question}  `);
    assert.equal(await page.evaluate(() => window.sentQuestions.length), 0);
    await page.keyboard.press('Tab');
    assert.equal(await send.evaluate((button) => document.activeElement === button), true);
    await page.keyboard.press('Enter');
    await captions.getByText(question, { exact: true }).waitFor();
    await captions.getByText('You', { exact: true }).waitFor();
    assert.equal(await input.inputValue(), '');

    await emitCaption(page, {
      role: 'persona', id: 'answer-2', correlationId: 'external::aaaaaaaa-0000-4000-8000-000000000003',
      content: 'We have an education case study.',
    });
    await captions.getByText('We have an education case study.', { exact: true }).waitFor();
    await captions.getByText('Guide', { exact: true }).waitFor();
    await startSpeaking(page, 'follow-up-question');
    await emitCaption(page, {
      role: 'user', id: 'voice-2', correlationId: 'follow-up-question', content: 'Can you tell me more?',
    });
    await captions.getByText('Can you tell me more?', { exact: true }).waitFor();
    await captions.getByText('You', { exact: true }).waitFor();

    assert.deepEqual(await page.evaluate(() => ({
      sessions: window.captionSessions.length,
      microphones: window.microphoneRequests,
      sent: window.sentQuestions.map(({ sessionId, text }) => [Boolean(sessionId), text]),
    })), { sessions: 1, microphones: 1, sent: [[true, question]] });
    await page.keyboard.press('Tab');
    assert.equal(await close.evaluate((button) => document.activeElement === button), true);
    await page.keyboard.press('Enter');
    await input.waitFor({ state: 'hidden' });
  } finally {
    await page.close();
  }
  console.log('PASS one microphone and Voice session support speech, keyboard text and speech again');
}

async function voiceInterruptionFreezesPreviousCaption(browser) {
  const { page, captions, close } = await openGuide(browser, { width: 1440, height: 900 });
  const visibleCaption = (words) => assertCaption(page, captions, words);
  const oldAnswer = {
    role: 'persona', id: 'first-answer', utteranceId: 'opening',
    correlationId: 'first-spoken-question', content: 'I can help with a website.',
  };
  try {
    await emitCaption(page, { role: 'persona', id: 'greeting', content: 'Hello, I am the WeTrends guide.' });
    await visibleCaption('Hello, I am the WeTrends guide.');
    await startSpeaking(page, 'first-spoken-question');
    await emitCaption(page, { role: 'persona', id: 'greeting', content: ' Good to meet you.' });
    await visibleCaption('Hello, I am the WeTrends guide.');

    await emitCaption(page, { role: 'user', id: 'first-visitor', correlationId: 'first-spoken-question', content: 'What can you do?' });
    await visibleCaption('What can you do?');
    await emitCaption(page, oldAnswer);
    await visibleCaption(oldAnswer.content);
    await startSpeaking(page, 'second-spoken-question');
    await startSpeaking(page, 'second-spoken-question');
    await emitCaption(page, { ...oldAnswer, content: ' Here are the details.' });
    await emitCaption(page, {
      ...oldAnswer, id: 'delayed-tool-reply', utteranceId: 'tool-continuation', content: 'I found an old case study.',
    });
    await emitCaption(page, {
      role: 'user', id: 'first-visitor', correlationId: 'first-spoken-question', content: ' continued.',
    });
    await emitCaption(page, {
      role: 'persona', id: 'early-reply', correlationId: 'second-spoken-question', content: 'Early reply.',
    });
    await visibleCaption(oldAnswer.content);

    await emitCaption(page, {
      role: 'user', id: 'second-visitor', correlationId: 'second-spoken-question', content: 'Can you design a shop?',
    });
    await visibleCaption('Can you design a shop?');
    const answer = {
      role: 'persona', id: 'second-answer', correlationId: 'second-spoken-question', content: 'We can design a shop.',
    };
    await emitCaption(page, answer);
    await emitCaption(page, { ...answer, content: '', endOfSpeech: true });
    await emitCaption(page, { ...answer, content: 'Discarded audio.', endOfSpeech: true, interrupted: true });
    await visibleCaption(answer.content);

    await emitCaption(page, {
      role: 'user', id: 'unfinished-first-transcript', correlationId: 'first-spoken-question',
      content: 'Late words from the first turn with a previously unseen message ID.',
    });
    await visibleCaption(answer.content);
    const fallback = {
      role: 'user', id: 'spoken-without-onset', correlationId: 'fallback-after-known-speech', content: 'Do you also',
    };
    await emitCaption(page, fallback);
    await emitCaption(page, { ...fallback, correlationId: undefined, content: ' design logos?' });
    await visibleCaption('Do you also design logos?');
    await emitCaption(page, { ...answer, id: 'second-answer-continuation', content: 'A late reply from the second turn.' });
    await visibleCaption('Do you also design logos?');
    await close.click();
  } finally {
    await page.close();
  }
  console.log('PASS voice onset freezes the old caption until new visitor speech appears');
}

async function voiceOnsetWithoutCorrelationKeepsCaptionFrozen(browser) {
  const { page, captions, close } = await openGuide(browser, { width: 1440, height: 900 });
  const visibleCaption = (words) => assertCaption(page, captions, words);
  const oldAnswer = {
    role: 'persona', id: 'initial-answer', correlationId: 'earlier-speech', content: 'We build websites.',
  };
  try {
    // A recognised USER event also establishes the first turn if no onset was published.
    await emitCaption(page, {
      role: 'user', id: 'initial-visitor', correlationId: 'earlier-speech', content: 'What do you do?',
    });
    await visibleCaption('What do you do?');
    await emitCaption(page, oldAnswer);
    await visibleCaption(oldAnswer.content);

    await startSpeaking(page, 'unknown');
    await emitCaption(page, { ...oldAnswer, correlationId: undefined, content: ' Here is our old reply.' });
    await emitCaption(page, {
      role: 'user', id: 'delayed-user-transcript', correlationId: 'earlier-speech', content: 'More old words.',
    });
    await emitCaption(page, { role: 'persona', id: 'unowned-answer', content: 'No turn ID.' });
    await emitCaption(page, { role: 'user', id: 'unowned-user', correlationId: 'unknown', content: 'No speech turn ID.' });
    await visibleCaption(oldAnswer.content);

    const currentSpeech = {
      role: 'user', id: 'new-visitor', correlationId: 'speech-after-unknown-onset', content: 'Do you make',
    };
    await emitCaption(page, currentSpeech);
    await emitCaption(page, { ...currentSpeech, correlationId: undefined, content: ' online shops?' });
    await visibleCaption('Do you make online shops?');
    await emitCaption(page, {
      role: 'persona', id: 'new-reply', correlationId: 'speech-after-unknown-onset', content: 'Yes, we do.',
    });
    await visibleCaption('Yes, we do.');

    await startSpeaking(page, 'unknown');
    await startSpeaking(page, 'unknown');
    await emitCaption(page, {
      role: 'user', id: 'late-first-overlap', correlationId: 'overlap-a', content: 'Late words from the first onset.',
    });
    await visibleCaption('Yes, we do.');
    await emitCaption(page, {
      role: 'user', id: 'second-overlap', correlationId: 'overlap-b', content: 'Unverifiable words from the second onset.',
    });
    await visibleCaption('Yes, we do.');
    await startSpeaking(page, 'known-after-overlap');
    await startSpeaking(page, 'known-after-overlap');
    await emitCaption(page, {
      role: 'user', id: 'known-after-overlap-visitor', correlationId: 'known-after-overlap', content: 'Here is a known turn.',
    });
    await visibleCaption('Here is a known turn.');
    await emitCaption(page, {
      role: 'user', id: 'another-late-overlap', correlationId: 'overlap-c', content: 'Still unverifiable after the known turn.',
    });
    await visibleCaption('Here is a known turn.');
    await close.click();
  } finally {
    await page.close();
  }
  console.log('PASS unknown voice onset waits for attributable visitor words and ignores late captions');
}

async function typedQuestionSupersedesPreviousCaptions(browser) {
  const { page, guide, captions, close } = await openGuide(browser, { width: 1440, height: 900 });
  const input = guide.getByRole('textbox', { name: 'Type a question' });
  const visibleCaption = (words) => assertCaption(page, captions, words);
  const speech = {
    role: 'user', id: 'visitor-question', correlationId: 'spoken-question', content: 'Do you design websites?',
  };
  const oldAnswer = {
    role: 'persona', id: 'earlier-answer', correlationId: 'spoken-question', content: 'Yes, we do.',
  };
  try {
    await startSpeaking(page, speech.correlationId);
    await emitCaption(page, speech);
    await emitCaption(page, oldAnswer);
    await visibleCaption(oldAnswer.content);

    const question = 'Could you show me an education website case study?';
    await input.fill(question);
    await input.press('Enter');
    await visibleCaption(question);
    await emitCaption(page, { ...speech, content: ' Is there a website?' });
    await emitCaption(page, { ...oldAnswer, utteranceId: 'earlier-tool-result', content: 'An old case study.' });
    await visibleCaption(question);

    const correlationId = 'external::aaaaaaaa-0000-4000-8000-000000000004';
    const answer = { role: 'persona', id: 'education-reply', correlationId, utteranceId: 'before-tool' };
    await emitCaption(page, { ...answer, content: 'Let me check.' });
    await visibleCaption('Let me check.');
    assert.match(await lookUpResources(page, correlationId), /Nopeca/);
    await emitCaption(page, { ...answer, utteranceId: 'after-tool', content: 'Nopeca' });
    await emitCaption(page, { ...answer, utteranceId: 'after-tool', content: ' is an example.' });
    await visibleCaption('Nopeca is an example.');
    await emitCaption(page, { ...oldAnswer, content: ' A final late fragment.' });
    await visibleCaption('Nopeca is an example.');
    await close.click();
  } finally {
    await page.close();
  }
  console.log('PASS typed questions keep old captions out and allow the current tool continuation');
}

async function visitorCanRetryAnUnansweredQuestion(browser) {
  const { page, guide, captions, close } = await openGuide(browser, { width: 1440, height: 900 });
  const input = guide.getByRole('textbox', { name: 'Type a question' });
  const noReply = guide.getByText('No reply from the guide yet. You can try again.', { exact: true });
  const question = 'Could you show me an education website case study?';
  const earlierReply = {
    role: 'persona', id: 'previous-answer',
    correlationId: 'external::aaaaaaaa-0000-4000-8000-000000000001',
    content: 'This is an earlier answer.',
  };
  try {
    await input.waitFor();
    await page.clock.install();
    await emitCaption(page, earlierReply);
    await captions.getByText(earlierReply.content, { exact: true }).waitFor();

    await page.evaluate(() => { window.rejectNextQuestion = true; });
    await input.fill(question);
    await input.press('Enter');
    await guide.getByText('Message could not be sent. Try again.', { exact: true }).waitFor();
    assert.equal(await input.inputValue(), question);

    await input.press('Enter');
    await captions.getByText(question, { exact: true }).waitFor();
    assert.equal(await input.inputValue(), '');
    await emitCaption(page, { ...earlierReply, content: 'The previous answer continued.' });
    await page.clock.fastForward(13_000);
    await noReply.waitFor({ timeout: 3_000 });
    assert.equal(await input.inputValue(), question);
    assert.equal(await page.evaluate(() => window.sentQuestions.length), 1, 'The site does not resend automatically');

    await input.press('Enter');
    await emitCaption(page, {
      role: 'persona', id: 'unverified-answer',
      correlationId: 'external::aaaaaaaa-0000-4000-8000-000000000002',
      content: 'A first fragment could belong to the earlier send.',
    });
    await assertCaption(page, captions, question);
    const currentCorrelation = 'external::aaaaaaaa-0000-4000-8000-000000000009';
    assert.match(await lookUpResources(page, currentCorrelation), /Nopeca/);
    await emitCaption(page, {
      role: 'persona', id: 'new-answer', correlationId: currentCorrelation,
      content: 'There is a relevant example.',
    });
    await captions.getByText('There is a relevant example.', { exact: true }).waitFor();
    await page.clock.fastForward(13_000);
    assert.equal(await noReply.count(), 0);
    assert.equal(await input.inputValue(), '');

    await input.fill('An unanswered follow-up.');
    await input.press('Enter');
    await input.fill('A newer unsent draft.');
    await page.clock.fastForward(13_000);
    await noReply.waitFor({ timeout: 3_000 });
    assert.equal(await input.inputValue(), 'A newer unsent draft.');
    await close.click();
  } finally {
    await page.close();
  }
  console.log('PASS rejected and unanswered text can be retried, and a newer draft is preserved');
}

async function staleToolRetiresOnlyItsOwnTypedSend(browser) {
  const { page, guide, captions, close } = await openGuide(browser, { width: 1440, height: 900 });
  const input = guide.getByRole('textbox', { name: 'Type a question' });
  const staleCorrelation = 'external::aaaaaaaa-0000-4000-8000-000000000010';
  const verifiedCorrelation = 'external::aaaaaaaa-0000-4000-8000-000000000011';
  const finalCorrelation = 'external::aaaaaaaa-0000-4000-8000-000000000012';
  const ask = async (question) => {
    await page.clock.fastForward(20);
    await input.fill(question);
    await input.press('Enter');
    await assertCaption(page, captions, question);
  };
  const caption = (correlationId, content) => emitCaption(page, { role: 'persona', id: correlationId, correlationId, content });
  try {
    await page.clock.install();
    await ask('First question about an education website case study.');
    await ask('Second question about an education website case study.');
    assert.match(await lookUpResources(page, verifiedCorrelation), /Nopeca/);
    await caption(verifiedCorrelation, 'The second question has a verified answer.');
    await assertCaption(page, captions, 'The second question has a verified answer.');

    const followUp = 'How large was the team?';
    await ask(followUp);
    await caption(staleCorrelation, 'This late answer could belong to the first send.');
    await assertCaption(page, captions, followUp);
    assert.match(await lookUpResources(page, staleCorrelation, 0), /Discard this search.*current question/);
    assert.equal(await guide.getByRole('region', { name: 'Clipboard' }).count(), 0);
    await caption(staleCorrelation, 'The old answer remains superseded.');
    await assertCaption(page, captions, followUp);
    await caption(finalCorrelation, 'The latest reply needs no tool.');
    await assertCaption(page, captions, 'The latest reply needs no tool.');
    await close.click();
  } finally {
    await page.close();
  }
  console.log('PASS a stale tool timestamp retires only its own send and restores subsequent no-tool captions');
}

async function captionsTravelWithVoiceSession(browser) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 568 }]) {
    const { page, guide, captions, close } = await openGuide(browser, viewport);
    try {
      await emitCaption(page, { role: 'persona', id: 'guide-1', content: 'This is your guide.' });
      const words = captions.getByText('This is your guide.', { exact: true });
      await words.waitFor();
      const originalCaption = await captions.elementHandle();
      const input = guide.getByRole('textbox', { name: 'Type a question' });
      const draft = 'A follow-up from the enquiry dock';
      await input.fill(draft);
      const originalInput = await input.elementHandle();
      const player = await guide.evaluateHandle((panel) => [...panel.querySelectorAll('video')]
        .find((video) => video.srcObject));
      const playerTime = await player.evaluate((video) => video.currentTime);
      await close.evaluate((button) => button.focus({ preventScroll: true }));

      await page.locator('#subhero').evaluate((element) => {
        window.scrollTo({ top: element.offsetTop + innerHeight / 2, behavior: 'instant' });
      });
      await settleScroll(page);
      assert.equal(await guide.evaluate((element) => getComputedStyle(element).position), 'fixed');
      assert.equal(await words.isVisible(), true);
      assert.equal(await input.inputValue(), draft);

      const step = page.getByText('Step 1 of 4', { exact: true });
      await step.evaluate((element) => {
        const top = element.getBoundingClientRect().top + scrollY - innerHeight * 0.68;
        window.scrollTo({ top, behavior: 'instant' });
      });
      await settleScroll(page);
      const [guideBox, stepBox] = await Promise.all([
        guide.boundingBox(),
        step.evaluate((element) => element.parentElement.getBoundingClientRect().top),
      ]);
      const dockGap = stepBox - guideBox.y - guideBox.height;
      assert.ok(dockGap >= 0 && dockGap <= 28, `Guide sits above the enquiry steps: ${dockGap}px`);
      assert.equal(await captions.evaluate((element, original) => element === original, originalCaption), true);
      assert.equal(await input.evaluate((element, original) => element === original, originalInput), true);
      assert.equal(await input.inputValue(), draft);
      assert.equal(await words.isVisible(), true);
      assert.equal(await close.evaluate((button) => document.activeElement === button), true);
      await page.waitForFunction(({ video, time }) => video.isConnected && video.currentTime > time, {
        video: player,
        time: playerTime,
      });
      assert.deepEqual(await player.evaluate((video) => video.srcObject.getTracks()
        .map((track) => [track.kind, track.readyState]).sort()), [['audio', 'live'], ['video', 'live']]);
      assert.equal(await page.evaluate(() => window.captionSessions.length), 1);
      await input.press('Enter');
      await captions.getByText(draft, { exact: true }).waitFor();
      await close.click();
    } finally {
      await page.close();
    }
  }
  console.log('PASS captions, playing media and the editable draft follow the guide from Hero to corner and enquiry dock');
}

async function captionsClearWithVoiceSession(browser) {
  const { page, guide, captions, start, close } = await openGuide(browser, { width: 1440, height: 900 });
  const input = guide.getByRole('textbox', { name: 'Type a question' });
  const say = (text, index) => emitCaption(page, {
    role: 'user', id: 'visitor', correlationId: 'visitor-question', content: text,
  }, index);
  try {
    await say('First session.');
    await captions.getByText('First session.', { exact: true }).waitFor();
    await input.fill('Unsent draft before closing');
    await close.click();
    await input.waitFor({ state: 'hidden' });
    await captions.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.captionMicrophones[0].readyState), 'ended');

    await say('Caption after closure.');
    await start.click();
    await captions.waitFor();
    assert.equal((await captions.textContent()).trim(), '');
    assert.equal(await input.inputValue(), '');
    await say('Second session.', 1);
    await captions.getByText('Second session.', { exact: true }).waitFor();
    await say('Caption from the previous session.');
    await settleScroll(page);
    await captions.getByText('Second session.', { exact: true }).waitFor({ timeout: 3_000 });
    assert.equal(await captions.getByText('Caption from the previous session.', { exact: true }).count(), 0);

    await input.fill('Unsent draft before disconnect');
    await page.evaluate(() => window.captionSessions[1].onClosed());
    await input.waitFor({ state: 'hidden' });
    await captions.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.captionMicrophones[1].readyState), 'ended');
    await say('Caption after disconnect.', 1);
    await guide.getByRole('button', { name: 'Try again', exact: true }).click();
    await captions.waitFor();
    assert.equal((await captions.textContent()).trim(), '');
    assert.equal(await input.inputValue(), '');
    await say('Third session.', 2);
    await captions.getByText('Third session.', { exact: true }).waitFor();
    await input.fill('Unsent draft before navigating away');

    const closedOnNavigation = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/homepage-avatar/session/' && response.request().method() === 'DELETE');
    await page.locator('header').getByRole('link', { name: 'Services', exact: true }).first().click();
    await page.waitForURL('**/services/');
    assert.equal((await closedOnNavigation).status(), 202);
    await page.goBack();
    await start.waitFor();
    await captions.waitFor({ state: 'hidden' });
    await start.click();
    await input.waitFor();
    assert.equal(await input.inputValue(), '');
    await close.click();
  } finally {
    await page.close();
  }
  console.log('PASS ending, disconnecting and leaving the homepage clear captions and drafts and ignore late events');
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined });
  try {
    if (process.argv.includes('--typed-overlap')) {
      await staleToolRetiresOnlyItsOwnTypedSend(browser);
      return;
    }
    if (process.argv.includes('--caption-overlay')) {
      await stableCaptions(browser);
      return;
    }
    if (process.argv.includes('--first-analytics-choice')) {
      await firstAnalyticsChoiceKeepsTheHeroAndVoiceSession(browser);
      return;
    }
    await voiceInterruptionFreezesPreviousCaption(browser);
    await typedQuestionSupersedesPreviousCaptions(browser);
    await voiceOnsetWithoutCorrelationKeepsCaptionFrozen(browser);
    await visitorSendsFromTheVideo(browser);
    await visitorCanRetryAnUnansweredQuestion(browser);
    await staleToolRetiresOnlyItsOwnTypedSend(browser);
    await visitorSwitchesBetweenSpeechAndText(browser);
    await firstAnalyticsChoiceKeepsTheHeroAndVoiceSession(browser);
    await stableCaptions(browser);
    await captionsTravelWithVoiceSession(browser);
    await captionsClearWithVoiceSession(browser);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
