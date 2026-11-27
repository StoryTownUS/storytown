import { HistoryFigure } from '../_shared/HistoryFigure';
import { articleImages } from '../_shared/articleImages';
import { HistoryArticle, storyMetadata, type HistoryStory } from '../_shared/HistoryArticle';
const story: HistoryStory = {
 slug:"intel-4004-microprocessor", title:"The Calculator That Became a Computer", category:"Inside the machine", description:"How a Japanese calculator order, a multinational engineering team, and a silicon chip helped make the microprocessor possible.", dek:"The path to a computer on a chip began with a calculator—and with people who disagreed about how to build it.",
 body:<>
<h2>A computer used to take up space</h2>
<p>A modern processor is easy to overlook. It hides under a cooling system or inside a sealed device, a small square that does not look like the source of so much activity. Yet a processor is responsible for following instructions, doing calculations, and coordinating the work that makes software run.</p>
<p>For a long time, those functions were distributed across many components. A computer was an arrangement of parts, often occupying cabinets or rooms. Making a processor smaller was not merely a matter of squeezing the same machine into a tighter box. It required a new way to manufacture and organize its electronic circuitry.</p>
<h2>A calculator crosses the Pacific</h2>
<p>In 1969, the Japanese calculator company Busicom approached Intel, then a young American semiconductor company, about chips for calculators. Busicom's engineers had specific requirements. Intel had to decide how to satisfy them without creating an expensive assortment of special-purpose components.</p>
<p>Ted Hoff saw an alternative: instead of building separate hardware for every function, what if a more general-purpose chip could follow different instructions stored in memory? Stan Mazor helped develop the architecture, while Busicom engineer Masatoshi Shima worked closely on the calculator's requirements and logic.</p>
<p>This distinction is deceptively important. A fixed-function device is like a machine built to perform one recipe. A programmable processor is closer to a cook who can follow many recipes. It still needs ingredients, tools, and instructions; the analogy is imperfect. But changing the instructions changes what the same hardware can do.</p>

<HistoryFigure image={articleImages.busicom} caption="The Busicom 141-PF printing calculator: a concrete destination for the processor and its supporting chips." compact/>
<h2>An idea is not yet a chip</h2>
<p>A good architectural plan is not the same thing as a manufacturable object. Federico Faggin joined Intel in 1970 with experience in silicon-gate technology. Working with Shima, he led the detailed chip design and made the processor physically realizable.</p>
<p>Their work produced the Intel 4004, introduced commercially in 1971 as part of a family of chips. The processor contained about 2,300 transistors. That number sounds modest next to modern devices, but consider what it represented: thousands of tiny electronic components patterned and connected on one piece of silicon to perform the central work of a computer.</p>
<p>A processor was not suddenly a complete computer all by itself. The 4004 required memory and other supporting chips. Nor was it the first attempt to put processor functions into integrated circuits; other teams were pursuing related approaches. Its importance lies in being an early commercially available single-chip microprocessor that showed what a programmable processor could become.</p>
<h2>What does a CPU actually do?</h2>
<p>Think of a CPU as a very fast, very literal reader of instructions. It fetches an instruction, interprets what action is requested, and carries it out: perhaps adding numbers, comparing values, or moving data. Then it moves to the next instruction. Modern processors are vastly more complex than this simplified description, but the basic notion remains useful.</p>
<p>There is a strange beauty here. A processor does not need to understand the meaning of a photograph, a sentence, or a film. It carries out operations on representations of information. Layers of software and hardware build on those operations until a person can edit a movie, write a letter, or speak to someone across an ocean.</p>
<p>And the CPU itself is only one participant. Memory holds information; storage preserves it; input and output connect the machine to the world. The processor is crucial, but the system works because many parts cooperate.</p>

<HistoryFigure image={articleImages.cpu} caption="Fetch, decode, execute: a simplified view of following instructions. A processor still depends on memory and the rest of the system."/>
<h2>The manufacturing miracle</h2>
<p>To appreciate the achievement, don't imagine an engineer placing 2,300 separate switches onto a board with tweezers. Integrated circuits are made through processes that pattern materials onto silicon. Many devices are formed together through carefully controlled manufacturing steps. Later advances in photolithography and semiconductor fabrication allowed increasingly intricate circuits to be made at microscopic scales.</p>
<p>The astonishing change was therefore both intellectual and industrial. People had to invent the architecture, understand the physics, design the circuits, manufacture the materials, inspect failures, and repeat the process reliably. A processor is a collaboration made solid.</p>
<p>The 4004 did not create the whole modern computer world on its own. Its descendants and competitors developed through many companies and generations. But it offers an unforgettable point of entry: a calculator project helped reveal that a general-purpose computing engine could fit on a tiny chip.</p>
<h2>The question inside the square</h2>
<p>Look at a processor today. It seems quiet and almost featureless from the outside. Inside it is the accumulated result of decades of science and engineering. Behind the smooth surface are millions of choices made by people who rarely appear in the story.</p>
<p>The next time you see a CPU, don't ask only how fast it is. Ask how many discoveries had to meet before it could exist. And then follow the trail backward—to the transistor, the integrated circuit, and the strange human ambition to make matter follow instructions.</p>
 </>,
 sources:[
  {
    "title": "Computer History Museum — 1971 microprocessor milestone",
    "url": "https://www.computerhistory.org/siliconengine/microprocessor-integrates-cpu-function-onto-a-single-chip/",
    "note": "Intel 4004 team, technical context, and earlier multi-chip processor approaches"
  },
  {
    "title": "Computer History Museum — transistor invention",
    "url": "https://www.computerhistory.org/siliconengine/invention-of-the-point-contact-transistor/",
    "note": "The earlier device that made semiconductor computing possible"
  }
],
 courses:[
  {
    "title": "MIT OpenCourseWare — Computation Structures",
    "url": "https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/",
    "note": "Free technical course materials covering the path from digital logic to processors; no enrollment or certificate implied"
  }
],
 related:[{"title":"The Small Switch That Changed Everything","slug":"transistor-small-switch"}]
};
export const metadata=storyMetadata(story);
export default function Page(){return <HistoryArticle story={story}/>;}
