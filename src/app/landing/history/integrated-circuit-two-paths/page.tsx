import { HistoryFigure } from '../_shared/HistoryFigure';
import { articleImages } from '../_shared/articleImages';
import { HistoryArticle, storyMetadata, type HistoryStory } from '../_shared/HistoryArticle';

const story: HistoryStory = {
 slug: 'integrated-circuit-two-paths',
 title: 'The Circuit That Learned to Stay Together',
 description: 'Jack Kilby proved that a circuit could live in one piece of semiconductor. Robert Noyce and a Fairchild team helped make that idea manufacturable.',
 category: 'Inside the machine',
 dek: 'The transistor made electronics smaller. The wires between transistors threatened to make them impossibly complicated.',
 body: <>
 <p>Imagine trying to build a city by making every room separately, then joining every light, doorbell and telephone with its own wire. It might work for a few houses. Now imagine a million rooms. The problem is no longer just making each room. It is connecting them without losing your way.</p>
 <p>Electronic engineers faced a version of that problem in the 1950s. The transistor was a remarkable replacement for the bulky vacuum tube, but a useful circuit needed more than transistors. It needed resistors, capacitors and a web of connections. Every separate component had to be placed and joined. The more ambitious the machine, the more connections could fail.</p>

<HistoryFigure image={articleImages.transistor} caption="The transistor made control smaller. This is the original 1947 point-contact device, photographed later in an exhibition—not a photograph taken in 1947."/>
 <p>It was a strange moment: the components were becoming wonderfully small, but the act of assembling them threatened to keep the machines large, costly and unreliable. The transistor had solved one problem and exposed another.</p>
 <h2>One piece, many jobs</h2>
 <p>In 1958, Jack Kilby was a relatively new engineer at Texas Instruments. He had been thinking about how to escape the growing tangle of parts. Instead of asking how to connect ever more individual components, he asked whether the components themselves might be made from the same piece of semiconductor material.</p>
 <p>A semiconductor is a material whose electrical behavior engineers can control. A transistor made from one can act as an amplifier or a switch. Kilby's insight was to treat the material not merely as the home of a transistor but as the home of a whole circuit.</p>
 <p>His experiment was modest by modern standards. On September 12, 1958, a small germanium device demonstrated an oscillator: a circuit that produces a repeating electrical signal. The Smithsonian preserves an early integrated circuit from his work. It looks nothing like the sleek chips we recognize today. Its shape is irregular; its connections are visible. Yet it made a powerful claim: functions once assembled from separate pieces could share a single material foundation.</p>

<HistoryFigure image={articleImages.kilby} caption="Kilby’s circuit still needed visible external connections. This museum replica helps make those delicate wires tangible; it is not the original Smithsonian object."/>
 <p>That claim did not mean Kilby had already invented a practical way to manufacture millions of chips. His early devices still relied on delicate external connections, sometimes called flying wires. He had shown that a new kind of circuit could exist. Another question remained: how could people make it repeatedly, reliably, and at scale?</p>
 <h2>The problem with a brilliant demonstration</h2>
 <p>A prototype is proof that something can happen. A manufacturing method is proof that it can happen again and again. The distinction matters. Many inventions change the world only after another person solves the apparently less glamorous problem of making them dependable.</p>
 <p>Across the country at Fairchild Semiconductor, Robert Noyce was working within a different set of possibilities. Jean Hoerni had developed a planar process for making semiconductor devices with a protective oxide layer. That surface suggested something remarkable: rather than stringing tiny wires between components, why not put the connecting metal paths directly onto the chip?</p>
 <p>Noyce described an approach in which components and their interconnections could be built as a single structure. It was not simply a smaller version of Kilby's prototype. It pointed toward a different way of producing circuits. The Computer History Museum traces the 1959 patent concept to Noyce's use of Hoerni's planar process, and it credits the Fairchild team led by Jay Last with building working planar integrated circuits in 1960.</p>
 <p>Notice how quickly the familiar tale of a lone inventor becomes a story of a group. Hoerni's manufacturing technique, Noyce's interconnection idea, Last's team, and work on electrical isolation were all necessary to make a chip more than a beautiful laboratory demonstration. The team included engineers and technicians whose names are far less familiar than the company founders'.</p>

<HistoryFigure image={articleImages.circuit} caption="What changed was the relationship between the parts. A simplified conceptual comparison, not a schematic of either inventor’s circuit."/>
 <h2>Two answers to the same question</h2>
 <p>Kilby and Noyce are often named together as co-inventors of the integrated circuit. That shorthand is useful, provided it does not erase the differences between their contributions. Kilby demonstrated an early working circuit with active and passive components made from semiconductor material. Noyce proposed a planar, metal-connected structure better suited to high-volume manufacture. They did not work as one team, and their approaches were not identical.</p>
 <p>Nor did the idea arrive in an empty field. Researchers had already explored ways to combine electronic functions into compact structures. The Computer History Museum documents several competing approaches, as well as the later work needed to make the planar circuit practical. Inventions are often less like lightning bolts than conversations carried across laboratories.</p>
 <p>For years, the future of the integrated circuit was uncertain. Manufacturing yields were poor, and critics questioned whether making resistors and other components inside semiconductor material was sensible. A tiny circuit that works once is impressive. A tiny circuit that can be made by the thousands at an affordable price is a business, an industry, and eventually a new world of tools.</p>
<HistoryFigure image={articleImages.processor} caption="A later step: the Intel D4004 put a programmable processor on a chip. It still needed other components around it; the next story follows that development."/>
 <h2>What became possible</h2>
 <p>Once circuits could be made together, their complexity no longer required a matching explosion in hand-assembled wires. More functions could fit into less space. Manufacturing could become more repeatable. Engineers could begin to imagine not just smaller radios and calculators, but machines whose abilities expanded while their physical size shrank.</p>
 <p>The integrated circuit did not immediately create the personal computer, the smartphone, or digital cinema. Those would require many other discoveries, investments and people. But it changed the economics and the architecture of electronics. It created a path on which increasingly elaborate systems could be built.</p>
 <p>There is something almost literary in this history. The great breakthrough was not merely a smaller part. It was a new relationship between parts: components that no longer had to be assembled as strangers, each connected by a fragile wire, but could be formed as neighbors in one material landscape.</p>
 <p>And that is how a circuit learned to stay together. The next chapter would ask an even bolder question: if an entire circuit could fit on one chip, could the central logic of a computer fit there too?</p>
 </>,
 sources: [
 {title:'Smithsonian National Museum of American History — Integrated Circuit by Jack Kilby',url:'https://americanhistory.si.edu/collections/object/nmah_689592',note:'Museum object record identifying the 1958 germanium circuit and its components.'},
 {title:'Computer History Museum — All Semiconductor Solid Circuit Is Demonstrated',url:'https://www.computerhistory.org/siliconengine/all-semiconductor-solid-circuit-is-demonstrated/',note:'Detailed chronology and limitations of Kilby’s 1958 work.'},
 {title:'Computer History Museum — Practical Monolithic Integrated Circuit Concept Patented',url:'https://www.computerhistory.org/siliconengine/practical-monolithic-integrated-circuit-concept-patented/',note:'Noyce, Hoerni and the planar interconnection concept.'},
 {title:'Computer History Museum — First Planar Integrated Circuit Is Fabricated',url:'https://www.computerhistory.org/siliconengine/first-planar-integrated-circuit-is-fabricated/',note:'Jay Last and the Fairchild team’s 1960 manufacturing work.'},
 {title:'Jack Kilby — Nobel lecture on the integrated circuit',url:'https://doi.org/10.1002/1439-7641(20010917)2:8/9%3C482::AID-CPHC482%3E3.0.CO;2-Y',note:'First-person technical account, including the manufacturing doubts of the period.'}
 ],
 courses:[{title:'MIT OpenCourseWare — Computation Structures',url:'https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/',note:'Free university course materials on digital logic and how circuits become computers; technical, not a credential.'}],
 related:[{title:'The Small Switch That Changed Everything',slug:'transistor-small-switch'},{title:'The Calculator That Became a Computer',slug:'intel-4004-microprocessor'}]
};
export const metadata = storyMetadata(story);
export default function Page(){return <HistoryArticle story={story}/>;}
