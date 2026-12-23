import type { DocLine } from '@/utils/quizDocumentImport';

const PARAGRAPHS = [
  'Every spring, the town of Millbrook held a boat parade on the river. People tied ribbons to canoes and hung bells on the old ferry. Rosa loved the bells most of all.',
  'This year her grandfather let her paint the ferry by herself. He handed her a brush, a bucket of yellow paint and a ladder that wobbled on the dock.',
  'Rosa painted from breakfast until noon. Her arms ached, and yellow drops speckled her shoes. Still, she did not stop until the last board was bright.',
  'That night the wind roared like a hungry lion. Rain drummed on the roof, and the river climbed over the dock. Rosa pressed her nose to the cold window.',
  'In the morning the ferry was gone. Only a broken rope floated beside the dock. Rosa felt a stone settle in her stomach.',
  'Her grandfather put on his boots. “A river never hides a boat for long,” he said. They walked along the muddy bank and looked behind every willow tree.',
  'At last, Rosa heard a small ringing sound. The ferry rested on a sandbar, and its bells were singing in the breeze. The yellow paint had scratches on every side.',
  'Neighbors came with ropes and strong backs. They pulled until the ferry slid free. No one complained about the mud on their parade clothes.',
  'Rosa wanted to paint the scratches before the parade. Her grandfather shook his head. “Leave them,” he said. “Those marks tell people where she has been.”',
  'So the ferry led the parade with all its scratches showing. The bells rang, the crowd cheered, and Rosa stood at the front with yellow paint still on her shoes.',
];

export const paragraph = (n: number): string => PARAGRAPHS[n - 1];

export const TEST_TEXT = `Unit 3 Assessment
Section 1 | Fluency
Directions: Read the passage fluently to your teacher.
A gray cat sat on the wall. It watched the busy street below. When the bus came, the cat jumped down and hurried home for lunch.
STOP
Wait for your teacher before you go on.
Section 2 | Show What You Know
Directions: Read the passage. Then answer the questions.
The Yellow Ferry
by Dana Whitlow
1 ${paragraph(1)}
2 ${paragraph(2)}
3 ${paragraph(3)}
A Stormy Night
4 ${paragraph(4)}
5 ${paragraph(5)}
6 ${paragraph(6)}
7 ${paragraph(7)}
Ready for the Parade
8 ${paragraph(8)}
9 ${paragraph(9)}
10 ${paragraph(10)}
1. Read paragraph 4.
4 ${paragraph(4)}
What does “roared like a hungry lion” tell the reader about the wind?
A. It was quiet.
B. It was loud and strong.
C. It came from a zoo.
D. It smelled bad.
2. Which details show that the neighbors are helpful? Choose two answers.
A. They bring ropes.
B. They stay home.
C. They pull the ferry free.
D. They paint their boots.
E. They ring the bells.
3. Part A: What is a theme of the passage?
A. Always finish first.
B. Hard times can become part of a good story.
C. Rivers are dangerous.
D. Paint dries slowly.
Part B: Which sentence from the passage best supports the answer to Part A?
A. “Rosa painted from breakfast until noon.”
B. “Only a broken rope floated beside the dock.”
C. “Those marks tell people where she has been.”
D. “They pulled until the ferry slid free.”
4. Sort the phrases from the passage into each category.
Literal    Figurative
A broken rope floated
A stone settled in her stomach
The wind roared like a lion
Neighbors came with ropes
5. Number the events in the order they happened in the passage.
____ The ferry leads the parade.
____ Rosa paints the ferry.
____ A storm carries the ferry away.
____ Neighbors pull the ferry off the sandbar.
STOP. Wait for your teacher.
Section 3 | Grow What You Know
Directions: Answer each question. You may look back at the passage.
6. Read paragraphs 8 and 9. How do the neighbors and Grandfather each help Rosa?
7. Which word means the same as speckled?
A. spotted
B. folded
C. painted over
D. washed
8. Explain how Rosa changes from the start of the passage to the end.
Section 4 | Self-Reflection
Directions: Think about your work in this unit.
9. What did you learn about reading a story closely?
10. What do you want to practice next?`;

export const KEY_TEXT = `Answer Key
Section 1 | Fluency
Fluency Total Points: 4
Section 2 | Show What You Know
1. B
2 POINTS
2. A, C
2 POINTS
Award points as follows:
2/2 = 2 points
1/2 = 1 point
3. 4 POINTS
Part A: B
Part B: C
Students must correctly answer Part A in order to receive credit for Part B.
4. 4 POINTS
Literal: A broken rope floated, Neighbors came with ropes. Figurative: A stone settled in her stomach, The wind roared like a lion.
Award points as follows: 4/4 = 4, 3/4 = 3, 2/4 = 2, 1/4 = 1
5. 4 POINTS
1. Rosa paints the ferry.
2. A storm carries the ferry away.
3. Neighbors pull the ferry off the sandbar.
4. The ferry leads the parade.
Award points as follows: 4/4 = 4, 3/4 = 3, 2/4 = 2, 1/4 = 1
Section 3 | Grow What You Know
6. 5 POINTS
Answers will vary.
7. A
2 POINTS
8. 5 POINTS
Answers will vary.
Section 4 | Self-Reflection
Award two points to all students.
Total Points: 34`;

export const toLines = (text: string): DocLine[] =>
  text.split('\n').map((line) => ({ text: line }));
