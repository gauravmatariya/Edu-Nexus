const mongoose = require("mongoose");
const uri = "mongodb+srv://gauravmatariya:12081575@cluster0.0hhdzma.mongodb.net/studentDB?appName=Cluster0";
const mongoOptions = {
  maxPoolSize:               20,
  minPoolSize:               5,
  socketTimeoutMS:           45000,
  serverSelectionTimeoutMS:  5000,
  retryWrites:               true,
  connectTimeoutMS:          10000,
  heartbeatFrequencyMS:      10000,
  maxIdleTimeMS:             30000,
  family:                    4,
};

mongoose.connect(uri, mongoOptions)
  .then(() => {
    console.log("Connected successfully");
    process.exit(0);
  })
  .catch(err => {
    console.error("Connection failed:", err.message);
    process.exit(1);
  });
