import { MongoClient, GridFSBucket, ObjectId } from "mongodb";

const globalForMongo = globalThis as typeof globalThis & { practicalMongo?: Promise<MongoClient> };
async function mongoClient() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured");
  if (!globalForMongo.practicalMongo) {
    globalForMongo.practicalMongo = new MongoClient(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 10000 }).connect();
  }
  return globalForMongo.practicalMongo;
}
export async function practicalDb() {
  const client = await mongoClient();
  return client.db(process.env.MONGODB_DATABASE || "study_engine");
}
export async function recordingsBucket() {
  return new GridFSBucket(await practicalDb(), { bucketName: "practical_recordings" });
}
export { ObjectId };
