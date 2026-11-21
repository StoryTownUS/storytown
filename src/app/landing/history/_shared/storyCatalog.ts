/** Public editorial catalog: the index and sitemap share this source of truth.
 * Add a story only after its route exists; drafts can remain in the draft PR.
 */
export type StoryListing = {
  slug: string;
  title: string;
  description: string;
  category: string;
  invitation: string;
  image?: { width: number; height: number; src: string; alt: string; credit: string; creditUrl: string; license: string; licenseUrl: string };
};
export const historyCatalog: readonly StoryListing[] = [
  {
    slug: 'integrated-circuit-two-paths',
    title: 'The Circuit That Learned to Stay Together',
    category: 'Inside the machine',
    description: 'How Jack Kilby, Robert Noyce, Jean Hoerni and a Fairchild team helped make circuits that could live together on a chip.',
    invitation: 'A transistor could be tiny. Why did connecting thousands of them remain so difficult?'
  },
  {
    slug: 'transistor-small-switch',
    title: 'The Small Switch That Changed Everything',
    category: 'Inside the machine',
    description: 'A little piece of germanium at Bell Labs opened a path from fragile vacuum tubes to modern computers.',
    invitation: 'How did a fragile laboratory experiment become the building block of billions of tiny switches?',
    image: { width: 1600, height: 1199, src: '/history/transistor.webp', alt: "The original point-contact transistor built at Bell Labs in 1947, photographed in an exhibition", credit: "Windell Oskay", creditUrl: "https://commons.wikimedia.org/wiki/File:The_First_Transistor_ever_made,_built_in_1947_-_Bell_Labs.jpg", license: "CC BY 2.0", licenseUrl: "https://creativecommons.org/licenses/by/2.0/" },
  },
  {
    slug: 'intel-4004-microprocessor',
    title: 'The Calculator That Became a Computer',
    category: 'Inside the machine',
    description: 'How a Japanese calculator order, a multinational engineering team, and a silicon chip helped make the microprocessor possible.',
    invitation: 'A company asked for calculator parts. What it received helped change the meaning of a computer.',
    image: { width: 1600, height: 1067, src: '/history/intel-4004.webp', alt: "Close-up photograph of an Intel D4004 microprocessor", credit: "Thomas Nguyen", creditUrl: "https://commons.wikimedia.org/wiki/File:Intel_D4004.jpg", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/" },
  },
  {
    slug: 'muybridge-horse-in-motion',
    title: 'The Horse That Changed Motion',
    category: 'Capturing the world',
    description: 'How twelve photographs of a running horse made an invisible instant visible—and helped change the history of moving images.',
    invitation: 'What can a galloping horse teach us about seeing? In 1878, twelve cameras revealed a moment no one could hold.',
    image: { width: 1536, height: 952, src: '/history/horse-in-motion.webp', alt: "Eadweard Muybridge's 1878 photographic sequence showing a galloping horse and rider", credit: "Eadweard Muybridge / Library of Congress", creditUrl: "https://commons.wikimedia.org/wiki/File:The_Horse_in_Motion.jpg", license: "Public domain", licenseUrl: "https://creativecommons.org/publicdomain/mark/1.0/" },
  },
  {
    slug: 'guido-van-rossum-python',
    title: 'The Language That Wanted to Be Read',
    category: 'Giving machines a language',
    description: 'How Guido van Rossum began Python in 1989, and why a programming language built for people changed the possibilities of computing.',
    invitation: 'What if the instructions we give computers were easier for people to understand? A holiday experiment became a language used around the world.'
  },
  {
    slug: 'linux-1991-open-kernel',
    title: 'The Student Who Shared a Kernel',
    category: 'The machines beneath our feet',
    description: 'How a student’s experiment became the Linux kernel, and why the story also belongs to GNU and thousands of collaborators.',
    invitation: 'A student wanted to understand his computer. His experiment became a foundation that millions of people now use without noticing.'
  },
  {
    slug: 'arch-linux-simplicity',
    title: 'The Art of Building Your Own System',
    category: 'The machines beneath our feet',
    description: 'How Arch Linux made simplicity, documentation and user choice into an operating-system philosophy.',
    invitation: 'Could a computer be simpler by giving you more responsibility rather than hiding its workings?'
  },
  {
    slug: 'omarchy-opinionated-linux',
    title: 'The Computer as a Place to Work',
    category: 'The machines beneath our feet',
    description: 'Omarchy and the idea that a computer can be thoughtfully designed without taking control away from its user.',
    invitation: 'What if the place where we do our thinking were designed as carefully as the tools on a craftsperson’s bench?'
  }
] as const;
export const historyCategories = [
  'Inside the machine',
  'Capturing the world',
  'Giving machines a language',
  'The machines beneath our feet'
] as const;
