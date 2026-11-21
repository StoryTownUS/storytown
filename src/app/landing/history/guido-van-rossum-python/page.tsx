import { HistoryFigure } from '../_shared/HistoryFigure';
import { articleImages } from '../_shared/articleImages';
import { HistoryArticle, storyMetadata, type HistoryStory } from '../_shared/HistoryArticle';
const story: HistoryStory = {
 slug:'guido-van-rossum-python',title:'The Language That Wanted to Be Read',category:'Giving machines a language',
 description:'How Guido van Rossum began Python in 1989, and why a programming language built for people changed the possibilities of computing.',
 dek:'Computers are astonishingly fast at following instructions. The hard part is often helping people write instructions they can understand.',
 body:<>
 <h2>Instructions for a machine, written by a person</h2>
 <p>Imagine you want to explain to a friend how to make a cup of tea. You might say: boil water, put the tea in a cup, pour, and wait. Now imagine having to describe every movement of the kettle, every condition that could go wrong, and every step in a rigid language where one misplaced mark could stop the whole process. That begins to resemble the difficulty of programming.</p>
 <p>A computer can perform vast numbers of operations in the time it takes us to blink. But it does not know what we mean unless we express our instructions in a form it can execute. The history of programming languages is therefore not merely a history of machines. It is a history of people inventing better ways to describe their ideas.</p>
 <p>By the 1980s, programmers had many languages to choose from. Some offered extraordinary control, some were designed for teaching, and some helped specialists solve particular problems. Each made a bargain between what a machine needed and what a human could comfortably write. At a research institute in the Netherlands, a programmer named Guido van Rossum began thinking about a different bargain.</p>
 <h2>A project during the holidays</h2>
 <p>Van Rossum worked at CWI, the Dutch national research institute for mathematics and computer science. He had participated in work on ABC, a language intended to make programming easier for people who were not professional programmers. ABC had elegant ideas, but it did not become the broadly practical tool its designers hoped for. Van Rossum later described both what he admired about it and what frustrated him.</p>
 <p>By the late 1980s he was working on the Amoeba distributed operating system project. The team needed a convenient way to write scripts: small programs that could connect tasks and automate work. Van Rossum wanted something readable like ABC but more extensible and better suited to the working environment of Unix programmers.</p>
 <p>During the Christmas holiday period in December 1989, he began writing the interpreter for a new language. That is a wonderfully ordinary beginning for something that would later reach classrooms, laboratories, and companies around the world. It did not arrive with a grand unveiling. It began as a practical experiment by someone who had spent years learning what made a language pleasant or painful to use.</p>

<HistoryFigure image={articleImages.guido} caption="Guido van Rossum, photographed decades after the holiday experiment that began Python. The portrait’s Commons description identifies Dropbox as the setting."/>
 <h2>Why the spaces mattered</h2>
 <p>Look at a page of code and you will see words, punctuation, and empty space. In many programming languages, punctuation marks tell the computer where one group of instructions begins and another ends. Python famously uses indentation—how far a line is set in from the margin—to express that structure. The visual shape of the program helps communicate its logic.</p>
 <p>This was not the invention of readable programming from nothing. ABC and other languages had already explored ways to make code approachable. Van Rossum combined and adapted ideas: familiar operations, useful data structures such as lists and dictionaries, modules for organizing work, and a syntax intended to reward clarity. The achievement was in making the pieces work together in a language people wanted to use.</p>
 <p>Indentation does not automatically make every Python program beautiful. A confusing idea can still be written confusingly. But it makes one kind of mess harder to hide. The structure that the computer follows is also visible to the person reading the page. In that small design decision sits a large human question: should the tools we make encourage us to communicate clearly with one another?</p>

<HistoryFigure image={articleImages.indentation} caption="Here the indented instruction runs once for each name. This is a new teaching example, not a historical screenshot or original Python source."/>
 <h2>A name that refused to be solemn</h2>
 <p>And why Python? Not because van Rossum was fascinated by snakes. He was a fan of the British comedy series <em>Monty Python’s Flying Circus</em>. He wanted a short name with a little mystery and humor. The joke survives in a field that often takes itself very seriously.</p>
 <p>Python's first public release came in 1991. The language then grew through the contributions of many people: users who asked questions, developers who wrote libraries, volunteers who improved documentation, maintainers who fixed bugs, teachers who made it approachable, and communities that argued over what should change and what should remain stable.</p>
 <h2>What a language makes possible</h2>
 <p>Today Python is used for tasks that might appear unrelated: analyzing astronomical data, automating tedious office work, building websites, teaching beginners, and experimenting with artificial intelligence. The common thread is not that Python magically solves every problem. It is that a person can often express a useful idea without first mastering every detail of the machine underneath.</p>
 <p>That has consequences beyond convenience. When a tool is easier to read, more people can inspect it, learn from it, and change it. A scientist can write a program for an experiment. A student can make a tiny game. An artist can build an unexpected instrument. They still need patience and reasoning, but the threshold for beginning can become lower.</p>
 <p>Python also has limits. It is not the right choice for every job, and the work of turning a simple script into reliable software can be immense. But its success shows how much of computing's progress comes not from making machines faster, but from making ideas easier to share.</p>
<HistoryFigure image={articleImages.collaboration} caption="A language becomes a community through continuing contributions, review, and maintenance. This is a simplified illustration of shared software work."/>
 <h2>The invisible conversation</h2>
 <p>There is a curious reversal here. We speak of programming as telling a computer what to do. Yet much of the time programmers are writing for other programmers, including their future selves. A program may run for years, but people must read it, repair it, and explain it. Code is an instruction to a machine and a message between human beings.</p>
 <p>That may be the most enduring part of van Rossum's holiday experiment. Behind a language that now helps build enormous systems was a modest ambition: to make the work of expressing an idea a little less difficult. A machine needs instructions. A community needs something it can understand.</p>
 <p>Python is part of the image and video machinery that people can connect to Story Town. That makes van Rossum’s wish for readable instructions feel close to home. Behind a creative tool on a screen are people who made it possible for others to build one. Our <a href="/credits">acknowledgments</a> are another way to keep those people in view.</p>
 </>,
 sources:[
 {title:'Python documentation — Why was Python created?',url:'https://docs.python.org/3/faq/general.html#why-was-python-created-in-the-first-place',note:'Official account of the origins of the language'},
 {title:'Guido van Rossum — The Making of Python',url:'https://www.artima.com/articles/the-making-of-python',note:'Interview with the creator on ABC, Amoeba and early design choices'},
 {title:'CWI — Guido van Rossum on Python',url:'https://www.cwi.nl/documents/199049/CWI%2075%20years%20magazine%20ENG.pdf',note:'Research institute interview about the language’s beginnings'}],
 courses:[{title:'MIT OpenCourseWare — Introduction to Computer Science and Programming in Python',url:'https://ocw.mit.edu/courses/6-0001-introduction-to-computer-science-and-programming-in-python-fall-2016/',note:'Free introductory lecture and exercise materials; suitable for beginners, no MIT credit or certificate'}],
 related:[{title:'The Student Who Shared a Kernel',slug:'linux-1991-open-kernel'}]
};
export const metadata=storyMetadata(story);
export default function Page(){return <HistoryArticle story={story}/>;}
