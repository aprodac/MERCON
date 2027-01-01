/** node dist/scripts/addTrainingVideos.js <folder>: see services/media/addTrainingVideos.ts */
import { prisma } from '../db';
import { addTrainingVideos } from '../services/media/addTrainingVideos';

addTrainingVideos(process.argv[2])
  .then((lines) => lines.forEach((l) => console.log(l)))
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
