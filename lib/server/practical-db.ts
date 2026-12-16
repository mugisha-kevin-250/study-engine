import { MongoClient, GridFSBucket, ObjectId } from "mongodb";

const globalForMongo = globalThis as typeof globalThis & {
  practicalMongo?: Promise<MongoClient>;
};

async function mongoClient() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured");

  if (!globalForMongo.practicalMongo) {
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 0,
      maxIdleTimeMS: 30000,
      connectTimeoutMS: 10000,
      serverSelectionTimeoutMS: 10000,
      retryReads: true,
      retryWrites: true,
    });
    const connection = client.connect().catch(async (error) => {
      // Do not cache a rejected connection promise: a transient Atlas/TLS
      // failure must not make every later Save attempt fail immediately.
      if (globalForMongo.practicalMongo === connection) {
        globalForMongo.practicalMongo = undefined;
      }
      await client.close().catch(() => undefined);
      throw error;
    });
    globalForMongo.practicalMongo = connection;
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
