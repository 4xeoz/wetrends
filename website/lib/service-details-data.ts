import type { ServiceSlug } from './services-data';

type ServiceDetailCopy = {
  title: string;
  headline: string;
  description: string;
  features: string[];
  process: { step: string; title: string; description: string }[];
  benefits: { title: string; description: string }[];
  localFocus: string;
};

export const serviceDetails = {
  'video-production': {
    title: 'Video Production',
    headline: 'Cinematic Stories Built for Every Channel',
    description: 'From concept to final cut, we create video content designed for the audiences and platforms used by London, Surrey and UK teams.',
    features: ['Brand Films', 'Social Content', 'Motion Graphics', 'Commercials', 'Documentary Style', 'Product Videos', 'Event Coverage', 'Aerial/Drone'],
    process: [
      { step: '01', title: 'Discovery', description: 'We learn your brand, goals, and audience to craft the perfect concept.' },
      { step: '02', title: 'Pre-Production', description: 'Scriptwriting, storyboarding, location scouting, and crew assembly.' },
      { step: '03', title: 'Production', description: 'Professional filming with cinema-grade equipment and experienced crew.' },
      { step: '04', title: 'Post-Production', description: 'Editing, color grading, sound design, and motion graphics.' },
    ],
    benefits: [
      { title: 'Channel-Ready Edits', description: 'Formats and cut-downs are planned around the channels where the work will appear.' },
      { title: 'Brief-Matched Production', description: 'The crew, equipment and finish are selected for the creative brief and delivery requirements.' },
      { title: 'Planned Delivery', description: 'Scope, review rounds and delivery dates are agreed before production begins.' },
      { title: 'Flexible Filming', description: 'We film on location across London, Surrey and the wider UK.' },
    ],
    localFocus: 'We film on location across London, Surrey and the wider UK, with production planned around the brief and venue.',
  },
  'brand-identity': {
    title: 'Brand Identity',
    headline: 'Build a Brand People Can Recognise',
    description: 'We craft distinctive visual identities that capture your essence and resonate with your target audience across London, Surrey and the wider UK.',
    features: ['Logo Design', 'Visual Identity', 'Brand Guidelines', 'Packaging', 'Brand Strategy', 'Naming', 'Typography', 'Color Systems'],
    process: [
      { step: '01', title: 'Research', description: 'Deep dive into your market, competitors, and target audience.' },
      { step: '02', title: 'Strategy', description: 'Define your brand positioning, personality, and key messages.' },
      { step: '03', title: 'Design', description: 'Create visual concepts that bring your brand strategy to life.' },
      { step: '04', title: 'Rollout', description: 'Implement across all touchpoints with comprehensive guidelines.' },
    ],
    benefits: [
      { title: 'Increased Recognition', description: 'Consistent branding makes you memorable and builds trust over time.' },
      { title: 'Clearer Signals', description: 'A coherent identity helps people understand who you are and what you offer.' },
      { title: 'Distinct Positioning', description: 'A considered visual and verbal system helps distinguish your offer in its market.' },
      { title: 'Scalable Systems', description: 'Identity systems that grow with your business.' },
    ],
    localFocus: 'We help London, Surrey and UK organisations build distinctive identities that work across digital and physical touchpoints.',
  },
  'web-design': {
    title: 'Web Design',
    headline: 'Websites Designed Around Real User Journeys',
    description: 'We design and develop fast, accessible websites that make services, evidence and next steps clear across devices.',
    features: ['UI/UX Design', 'Development', 'E-commerce', 'Web Apps', 'SEO Optimization', 'CMS Integration', 'Performance', 'Analytics'],
    process: [
      { step: '01', title: 'Discovery', description: 'Understand your business goals, users, and technical requirements.' },
      { step: '02', title: 'Design', description: 'Create beautiful, intuitive designs focused on user experience.' },
      { step: '03', title: 'Development', description: 'Build with clean code using Next.js, React, and modern technologies.' },
      { step: '04', title: 'Launch', description: 'Rigorous testing, optimization, and deployment to your domain.' },
    ],
    benefits: [
      { title: 'Clear Conversion Paths', description: 'Calls to action and information architecture are designed around the intended user journey.' },
      { title: 'Performance-Conscious', description: 'Technical choices support fast loading, search visibility and a smoother experience.' },
      { title: 'Mobile First', description: 'Layouts and interactions are designed for small screens before being expanded for larger ones.' },
      { title: 'Built to Scale', description: 'Next.js architecture that grows with your business.' },
    ],
    localFocus: 'We work with London, Surrey and UK teams remotely and on location, with consultation details agreed for each project.',
  },
  'social-media': {
    title: 'Social Media',
    headline: 'Build Communities With a Clear Purpose',
    description: 'Social media planning, production and management aligned with your audience, brand and commercial goals.',
    features: ['Content Strategy', 'Creative Direction', 'Community Management', 'Analytics', 'Paid Social', 'Influencer Campaigns', 'Video Content', 'Reporting'],
    process: [
      { step: '01', title: 'Strategy', description: 'Develop a tailored strategy aligned with your business goals.' },
      { step: '02', title: 'Creation', description: 'Produce thumb-stopping content that reflects your brand voice.' },
      { step: '03', title: 'Publishing', description: 'Post at optimal times with compelling captions and hashtags.' },
      { step: '04', title: 'Optimization', description: 'Analyze performance and continuously refine for better results.' },
    ],
    benefits: [
      { title: 'Audience Fit', description: 'Content themes and formats are selected for the people you need to reach.' },
      { title: 'Measurable Campaigns', description: 'Campaign goals, tracking and reporting are agreed before launch.' },
      { title: 'Managed Coverage', description: 'Publishing, monitoring and response coverage are agreed around the brief.' },
      { title: 'Evidence-Led Iteration', description: 'Available platform data and audience signals inform each review cycle.' },
    ],
    localFocus: 'We create social content for London, Surrey and UK audiences while building reach around each client\'s real market.',
  },
  'animation': {
    title: 'Animation',
    headline: 'Bring Complex Ideas to Life',
    description: 'Dynamic motion design that explains, entertains, and engages. From 2D explainers to complex motion graphics, we make the complex simple and captivating.',
    features: ['2D Animation', 'Motion Graphics', 'Explainers', 'Micro-interactions', 'Logo Animation', 'Lottie Files', 'Character Design', 'UI Animation'],
    process: [
      { step: '01', title: 'Script', description: 'Craft a compelling narrative that communicates your message clearly.' },
      { step: '02', title: 'Storyboard', description: 'Visualize every scene to ensure the story flows perfectly.' },
      { step: '03', title: 'Design', description: 'Create distinctive visual styles that match your brand identity.' },
      { step: '04', title: 'Animate', description: 'Bring designs to life with smooth, engaging motion.' },
    ],
    benefits: [
      { title: 'Explain Simply', description: 'Complex products explained clearly through animated storytelling.' },
      { title: 'Channel Flexibility', description: 'Motion systems can be adapted for web, presentations and social formats.' },
      { title: 'Universal Appeal', description: 'Animation transcends language barriers for global audiences.' },
      { title: 'Endless Creative', description: 'Any concept is possible with the right animation approach.' },
    ],
    localFocus: 'Our animation work serves London, Surrey and UK clients through a flexible remote and on-location production model.',
  },
  'content-strategy': {
    title: 'Content Strategy',
    headline: 'Useful Content Built Around Buyer Questions',
    description: 'Research-led content designed to answer real questions, communicate expertise and support London, Surrey and UK buyer journeys.',
    features: ['SEO Content', 'Copywriting', 'Editorial', 'Storytelling', 'Blog Management', 'Email Campaigns', 'White Papers', 'Case Studies'],
    process: [
      { step: '01', title: 'Research', description: 'Identify high-value topics your audience is searching for.' },
      { step: '02', title: 'Outline', description: 'Structure content for maximum engagement and SEO value.' },
      { step: '03', title: 'Write', description: 'Craft compelling copy that informs, entertains, and converts.' },
      { step: '04', title: 'Optimize', description: 'SEO refinement, internal linking, and performance tracking.' },
    ],
    benefits: [
      { title: 'Search Foundation', description: 'Topics and page structures are aligned with relevant search intent.' },
      { title: 'Demonstrable Expertise', description: 'Original examples and clearly attributed evidence help readers assess your expertise.' },
      { title: 'Reusable Knowledge', description: 'Useful source material can support search, sales and social channels.' },
      { title: 'Consistent Voice', description: 'A unified tone across every channel and touchpoint.' },
    ],
    localFocus: 'We create content for London and Surrey buyers while preserving the wider UK relevance of each client\'s expertise.',
  },
} satisfies Record<ServiceSlug, ServiceDetailCopy>;
