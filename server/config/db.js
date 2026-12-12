import mongoose from 'mongoose';

export async function connectDB(mongoUri) {
  if (!mongoUri) {
    console.error('MONGO_URI is missing. Cannot connect to MongoDB.');
    process.exit(1);
  }

  try {
    await mongoose.connect(mongoUri);
    console.log(
      `MongoDB connected: ${mongoose.connection.host} (${mongoose.connection.name})`
    );
  } catch (err) {
    console.error('Mongoose connection failed:', err.message);
    process.exit(1);
  }
}
