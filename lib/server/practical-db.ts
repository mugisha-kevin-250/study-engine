import { getMongoDb, getMongoGridFS, ObjectId } from "./mongodb";

export async function practicalDb() {
  return getMongoDb();
}

export async function recordingsBucket() {
  return getMongoGridFS("practical_recordings");
}

export { ObjectId };
