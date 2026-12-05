import { corporateEventFaqs, corporateEventsDescription, corporateEventsPathname } from '../corporate-events-public-copy';
import {
  photoshootLocationTerms, photoshootPublicationTerms, photoshootsDescription, photoshootsPathname, photoshootSteps,
  teamHeadshots,
} from '../photoshoots-public-copy';
import { projectPublicSource } from './source-projection';

const corporateEventTopic = /\b(?:conferences?|corporate events?|company events?|launch events?|awards ceremon(?:y|ies))\b/i;
const headshotTopic = /\b(?:head[ -]?shots?|(?:team|group) (?:photos?|photography|portraits?))\b/i;
const photoshootTopic = /\b(?:photo[ -]?shoots?|portraits?|(?:product|graduation) photography)\b/i;
const portfolioTopic = /\b(?:portfolio|case stud(?:y|ies)|examples?|past work)\b/i;

const events = projectPublicSource({
  id: 'public:events',
  heading: 'Corporate Events',
  facts: [corporateEventsDescription, ...corporateEventFaqs.map(({ question, answer }) => `Corporate Events FAQ — ${question}\n${answer}`)],
  card: {
    title: 'Corporate Events',
    summary: corporateEventsDescription,
    pathname: corporateEventsPathname,
  },
  matchesQuery: (query, facts) => corporateEventTopic.test(query) && !portfolioTopic.test(query) &&
    facts.includes(corporateEventsDescription),
});

const photoshoots = projectPublicSource({
  id: 'public:photoshoots',
  heading: 'Photoshoots',
  facts: [
    photoshootsDescription,
    `${teamHeadshots.title}. ${teamHeadshots.copy}`,
    ...photoshootSteps.map(([, title, copy]) => `Photoshoot planning, ${title}: ${copy}`),
    photoshootLocationTerms,
    ...photoshootPublicationTerms.map((term) => `WeTrends photoshoots: ${term}.`),
  ],
  card: {
    title: 'Photoshoots',
    summary: photoshootsDescription,
    pathname: photoshootsPathname,
  },
  matchesQuery: (query, facts) => !portfolioTopic.test(query) && (
    headshotTopic.test(query) ? facts.includes(teamHeadshots.copy) :
      photoshootTopic.test(query) && facts.includes(photoshootsDescription)
  ),
});

export const eventAndPhotoshootSources = [events, photoshoots];
