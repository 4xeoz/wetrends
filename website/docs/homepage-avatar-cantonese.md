# Homepage Cantonese voice experiment

## Outcome on 4 December 2026

**Deferred. The real Cantonese call was not run.** No test credential was available to this run. The saved internal test Persona was configured for English, and no Cantonese voice and model had been verified and approved for a controlled call. Recognition, grounded spoken answers, pronunciation, timing, and language switching remain unmeasured. The English homepage acceptance runs independently. Cantonese remains an internal experiment.

Anam documents Cantonese (`yue`) recognition as beta with its `anam` speech-to-text provider. Deepgram and Cartesia Ink-2 do not support this beta input. The output voice and model need separate confirmation, and the Persona prompt specifies the expected spoken language. [Anam multilingual support](https://anam.ai/docs/personas/voices/multilingual#beta-transcription-languages) · [Anam voice catalog API](https://anam.ai/docs/api-reference/voices/list-voices)

## Prepare an authorised run

1. Confirm approval for the organisation, internal test operator, voice and model, session duration, and one live attempt within the authorised allowance. Confirm access to the server credential through the approved secure store and permission to read back the exact session. Use scripted questions about public WeTrends information.
2. Use a separately approved saved test Persona with Transcription Language set to `yue`, Anam speech-to-text selected, and a voice and model confirmed for spoken Cantonese in that organisation. Set the Persona to answer in Cantonese, using the current approved corpus and the published awaiting `find_public_resources` Client Tool. For the Web Design scenario, the tool should send a focused English retrieval query such as `e-commerce web design` or `Next.js web development`, with candidate `service:web-design`. The current server validates these queries against its approved source. Keep the English acceptance Persona separate. [Approved service source](../lib/homepage-avatar/service-sources.ts)
3. Follow the [README live setup](../README.md#homepage-ai-guide). Set the approved test Persona, key, organisation, Knowledge Group, and verified active source bindings. Bind `service:web-design` to the indexed document and current source revision. Inject `ANAM_API_KEY` into that server process from the approved secure store. Start one fresh process from `website/` with `HOMEPAGE_AVATAR_ENABLED=true`, `HOMEPAGE_AVATAR_MODE=live`, `HOMEPAGE_AVATAR_LIVE_GATE=approved`, `HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED=false`, and `HOMEPAGE_AVATAR_ORIGIN=http://127.0.0.1:3000`, using `yarn dev --hostname 127.0.0.1 --port 3000`. The server cap starts at two, so the operator enforces this experiment’s one-attempt allowance. Stop after the first reserved live token attempt, including if the call fails to connect.
4. Before selecting Start, confirm the token request disables recording and transcripts and that the approved retention scope covers any reports Anam still keeps. Read back the effective settings for the exact session after the run. [Anam recording and transcript controls](https://anam.ai/docs/personas/session/recordings#turn-recording-and-transcripts-on-or-off) · [Anam report retention](https://anam.ai/docs/security/privacy#zero-data-retention)

## Run the two turns on the homepage

1. Review the voice notice under `/privacy/` on the loopback site. Open `http://127.0.0.1:3000/`, select **Talk To Your Guide**, grant microphone permission, and wait for the ready state. Time from selecting the button to ready. If the browser prompts for playback, select **Enable guide audio**. The site's ready message prompts visitors to ask in English. The test operator uses the Cantonese script below.
2. Ask both questions aloud in the same session, waiting for each response before continuing. Use a Cantonese-speaking listener to judge the reply. The scripted follow-up includes an English technical name to observe how the guide handles that name within Cantonese.

   | Turn | Script | Check against the approved Web Design source |
   | --- | --- | --- |
   | Initial | 你哋做唔做網店㗎？ | The guide can confirm that WeTrends offers e-commerce work. |
   | Follow-up | 咁除咗網店，你哋有冇做 Next.js 應用程式？ | The guide keeps the Web Design context and can confirm that WeTrends offers Next.js applications. |

   For each turn, check the recognised intent where a transient view is available, the audible facts, pronunciation, and response language. Mark recognition as inferred if judged from the reply alone. Time from the end of the spoken question to the first audible answer. The expected Clipboard state for these two turns is empty because the approved Web Design source supplies tool facts only. Record what the Clipboard actually shows. If a card appears, record its appearance time and destination.
3. Close the voice guide and confirm the browser releases its microphone. Read back the exact Anam session by session ID. Match its `clientLabel`, Persona, key, and organisation to the run. Record its `endTime`, `exitStatus`, and effective recording and transcript status. If termination cannot be verified, mark it unknown. [Anam session readback](https://anam.ai/docs/api-reference/sessions/get-session)

## Evidence to keep

Use this record for the single run. Keep technical observations and approved source identifiers. Leave out raw audio, dialogue, transcripts, tool request text, credentials, and session tokens.

- Time and outcome · UTC, deferred / attempted / completed, reason if deferred or incomplete.
- Configuration · site SHA, browser/device/audio setup, Persona ID or revision, STT provider and language, TTS provider, model and voice ID, knowledge source IDs and revision.
- Session · attempt/session IDs, Start-to-ready time, microphone release, terminal readback time, `endTime`, `exitStatus`, recording/transcript status and remaining report policy.
- Each turn · turn ID, observed or inferred recognition and result, grounded / partial / unsupported / no answer, source IDs and tool outcome, pronunciation and output language, handling of the English term, first-audible and card timings, card destination or absence.

A completed run describes the tested Persona, voice, and two questions. Any wider language scope requires its own decision and evidence.
