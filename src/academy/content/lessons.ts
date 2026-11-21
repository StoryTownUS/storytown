import { curriculum } from "./curriculum";
import { lesson11 } from "./lesson-1-1";
import { lesson12 } from "./lesson-1-2";
import { lesson13 } from "./lesson-1-3";
import { lesson14 } from "./lesson-1-4";
import { lesson21 } from "./lesson-2-1";
import { lesson22 } from "./lesson-2-2";
import { lesson23 } from "./lesson-2-3";
import { lesson24 } from "./lesson-2-4";
import { lesson31 } from "./lesson-3-1";
import { lesson32 } from "./lesson-3-2";
import { lesson41 } from "./lesson-4-1";
import { lesson33 } from "./lesson-3-3";
import { lesson34 } from "./lesson-3-4";
const authored = [lesson11, lesson12, lesson13, lesson14, lesson21, lesson22, lesson23, lesson24, lesson31, lesson32, lesson33, lesson34, lesson41];
export const lessons = curriculum.map(
  (lesson) =>
    authored.find((item) => item.module_id === lesson.module_id) ?? lesson,
);
