
const cron = require("node-cron");
const User = require("../models/User");
const DummyTransaction = require("../models/DummyTransaction");

let isRunning = false;
let nextRunAt = null;
let cronStarted = false;

// Random amount: $10-$300, multiples of $10.
// Random amount: $10-$300, multiples of $10.
// Smaller amounts have higher probability.
function generateRandomAmount() {
  const amounts = [];

  for (let amount = 10; amount <= 300; amount += 10) {
    let weight;

    if (amount <= 50) weight = 10;
    else if (amount <= 100) weight = 6;
    else if (amount <= 200) weight = 2;
    else weight = 1;

    for (let i = 0; i < weight; i++) {
      amounts.push(amount);
    }
  }

  return amounts[Math.floor(Math.random() * amounts.length)];
}

// Same demoNames list as /promo-withdraw.
const demoNames = [
  "Aarav Patil", "Rohan Sharma", "Aditya Singh", "Rahul Verma", "Vikas Yadav", "Amit Kumar", "Ankit Gupta",
  "Sandeep Mishra", "Vivek Tiwari", "Rajesh Patel", "Mohit Sharma", "Ravi Yadav", "Akash Singh", "Deepak Verma",
  "Pankaj Kumar", "Nitin Sharma", "Karan Malhotra", "Saurabh Gupta", "Abhishek Jain", "Manish Patel", "Harsh Mehta",
  "Yash Shah", "Dhruv Patel", "Jay Mehta", "Meet Shah", "Kunal Joshi", "Rakesh Solanki", "Pravin Chauhan",
  "Vimal Desai", "Chirag Modi", "Hardik Patel", "Nilesh Gandhi", "Vijay Parmar", "Sanjay Bhatt", "Rohit Trivedi",
  "Gautam Shah", "Aman Joshi", "Vikas Mehra", "Anurag Singh", "Shubham Yadav", "Ayush Pandey", "Kartik Sharma",
  "Prashant Tiwari", "Ritesh Verma", "Sachin Mishra", "Vinay Kumar", "Akhil Gupta", "Rajat Singh", "Harshit Jain",
  "Sumit Patel", "Arjun Kapoor", "Kabir Khanna", "Vivaan Arora", "Ishaan Malhotra", "Reyansh Sethi", "Ayaan Batra",
  "Dev Sharma", "Aryan Gupta", "Krish Verma", "Laksh Yadav", "Priya Sharma", "Pooja Patel", "Sneha Verma",
  "Neha Gupta", "Riya Singh", "Anjali Yadav", "Kavita Mishra", "Simran Kaur", "Komal Sharma", "Aarti Patel",
  "Megha Verma", "Swati Gupta", "Ritu Singh", "Nisha Sharma", "Divya Patel", "Pallavi Verma", "Shreya Gupta",
  "Anita Singh", "Monika Yadav", "Jyoti Mishra", "Sonia Sharma", "Rashmi Patel", "Preeti Verma", "Sakshi Gupta",
  "Tanya Singh", "Payal Sharma", "Madhuri Patel", "Nandini Verma", "Khushi Gupta", "Isha Singh", "Radhika Sharma",
  "Muskan Patel", "Ananya Verma", "Kiara Gupta", "Myra Singh", "Meher Sharma", "Siya Patel", "Aarohi Verma",
  "Aakash Rao", "Ramesh Gowda", "Suresh Naidu", "Vinod Reddy", "Prakash Rao", "Mahesh Gowda", "Harsha Naik",
  "Lokesh Shetty", "Ganesh Hegde", "Kiran Acharya", "Darshan Rao", "Naveen Gowda", "Tejas Shetty", "Raghav Rao",
  "Anand Murthy", "Pradeep Hegde", "Manjunath Naik", "Srinivas Rao", "Venkatesh Gowda", "Ashwin Shetty",
  "Arvind Menon", "Rahul Nair", "Joseph Mathew", "Bibin George", "Vishnu Pillai", "Akhil Kurup", "Nikhil Menon",
  "Sandeep Nair", "Manu Varghese", "Rakesh Panicker", "Karthik Iyer", "Arjun Subramanian", "Hari Krishnan",
  "Pravin Natarajan", "Ashwin Balaji", "Raghav Raman", "Vivek Chandran", "Naveen Iyer", "Gokul Swamy",
  "Dinesh Pillai", "Sai Reddy", "Praneeth Goud", "Venkatesh Naidu", "Harsha Varma", "Ajay Chowdary", "Ram Charan",
  "Surya Teja", "Nani Krishna", "Bharat Rao", "Kiran Reddy", "Gurpreet Singh", "Harpreet Kaur", "Jaspreet Singh",
  "Maninder Gill", "Hardeep Sandhu", "Kuldeep Brar", "Navjot Sidhu", "Paramveer Singh", "Rupinder Dhillon",
  "Amritpal Grewal", "Rajveer Rathore", "Vikram Sisodia", "Pratap Chauhan", "Gajendra Shekhawat", "Ajit Rajawat",
  "Lokesh Bhati", "Sohan Parihar", "Mahendra Solanki", "Bhawani Jhala", "Dinesh Tanwar", "Amit Dahiya",
  "Rohit Hooda", "Vikas Malik", "Naveen Jakhar", "Deepak Sangwan", "Ajay Kadian", "Karan Punia", "Mukesh Deswal",
  "Yogesh Phogat", "Parveen Mor", "Ankit Yadav", "Shivam Mishra", "Ayush Pandey", "Vivek Dubey", "Rahul Tripathi",
  "Mohit Srivastava", "Abhishek Shukla", "Aman Bajpai", "Kunal Pathak", "Deepak Awasthi", "Nitish Kumar",
  "Chandan Jha", "Pankaj Thakur", "Mukesh Sinha", "Saurabh Rai", "Gautam Anand", "Manish Ojha", "Rahul Narayan",
  "Sunil Paswan", "Abhay Mandal", "Soumik Banerjee", "Arijit Chatterjee", "Sayan Ghosh", "Debashish Bose",
  "Subrata Das", "Prasenjit Roy", "Tapas Sen", "Kaushik Mitra", "Anirban Dutta", "Souvik Pal", "Satyajit Nayak",
  "Debasis Sahoo", "Prakash Mohanty", "Manas Panda", "Santosh Rout", "Rajesh Pati", "Bikash Swain", "Chandan Jena",
  "Rakesh Behera", "Dillip Samal", "Ritam Bora", "Anup Deka", "Pranab Saikia", "Nayan Gogoi", "Dipak Kalita",
  "Rahul Baruah", "Kaushik Talukdar", "Manas Bhuyan", "Bikram Phukan", "Ajit Bordoloi", "Ravi Soren", "Ajay Murmu",
  "Deepak Hembrom", "Vikash Tudu", "Rajesh Kisku", "Pankaj Marandi", "Nitesh Minz", "Santosh Besra", "Akash Purty",
  "Rohit Mahli", "Mohit Rawat", "Rahul Negi", "Deepak Bisht", "Ankit Nautiyal", "Saurabh Gusain", "Lokesh Kunwar",
  "Pankaj Bhandari", "Ashish Uniyal", "Akash Dhami", "Nitin Bartwal", "Aamir Khan", "Bilal Mir", "Tariq Lone",
  "Adil Bhat", "Sameer Zargar", "Junaid Sofi", "Imran Parray", "Faisal Butt", "Arif Andrabi", "Yasin Malik",
  "Kevin Dsouza", "Ryan Fernandes", "Jason Pinto", "Allan Mascarenhas", "Trevor Almeida", "Aaron Menezes",
  "Joel Sequeira", "Edwin Rebello", "Rohan Correia", "Clive Noronha", "Aryan Malhotra", "Kabir Khanna",
  "Vivaan Arora", "Ishaan Kapoor", "Reyansh Mehra", "Ayaan Sethi", "Dev Batra", "Aryan Oberoi", "Krish Talwar",
  "Laksh Juneja", "Priya Malhotra", "Simran Arora", "Riya Kapoor", "Ananya Khanna", "Kiara Batra", "Myra Talwar",
  "Siya Oberoi", "Meher Juneja", "Aarohi Sethi", "Shanaya Mehra", "Aarav Deshmukh"
];

// Same 7-digit ID generation as /promo-withdraw.
function generateRandomId() {
  return Math.floor(1000000 + Math.random() * 9000000);
}

//  function getRandomInterval() {
//   // Random interval between 10 and 15 minutes
//   return (10 + Math.floor(Math.random() * 6)) * 60 * 1000;
// }

function getRandomInterval() {
  // Fixed interval: 1 minute
  return 1 * 60 * 1000;
}

async function processPromoDemoWithdrawal() {
  if (isRunning) {
    console.log("[Promo Demo Withdrawal] Previous run is still in progress.");
    return;
  }

  isRunning = true;

  try {
    const promoUsers = await User.find({
      role: { $regex: /^promo$/i }
    }).select("userId");

    if (!promoUsers.length) {
      console.log("[Promo Demo Withdrawal] No promo users found. Check User.role.");
      return;
    }

    const selectedUser =
      promoUsers[Math.floor(Math.random() * promoUsers.length)];

    const displayName =
      demoNames[Math.floor(Math.random() * demoNames.length)];

    const generatedId = generateRandomId();
    const amount = generateRandomAmount();

    // Save as a clearly identified simulated record.
    const createdRecord = await DummyTransaction.create({
      userId: selectedUser.userId,
      generatedId,
      displayName,
      amount,
      type: "Withdrawal",
      description:
        `DEMO ONLY - Simulated withdrawal of $${amount}. ` +
        `Demo ID: ${generatedId}. No actual USDT payout.`,
      createdAt: new Date()
    });

    console.log(
      `[Promo Demo Withdrawal] Created successfully: ` +
      `Name=${displayName}, GeneratedID=${generatedId}, ` +
      `PromoUserID=${selectedUser.userId}, Amount=$${amount}, ` +
      `RecordID=${createdRecord._id}`
    );

  } catch (error) {
    console.error("[Promo Demo Withdrawal] Error:", error);
  } finally {
    isRunning = false;
    nextRunAt = Date.now() + getRandomInterval();
  }
}

function startPromoDemoWithdrawalCron() {
  // Run only on PM2 instance 0 in cluster mode.
  if (
    process.env.NODE_APP_INSTANCE &&
    process.env.NODE_APP_INSTANCE !== "0"
  ) {
    console.log(
      "[Promo Demo Withdrawal] Skipped on PM2 instance",
      process.env.NODE_APP_INSTANCE
    );
    return;
  }

  if (cronStarted) {
    console.log("[Promo Demo Withdrawal] Cron already started.");
    return;
  }

  cronStarted = true;

  cron.schedule("* * * * *", async () => {
    if (!nextRunAt || Date.now() < nextRunAt) return;
    await processPromoDemoWithdrawal();
  }, {
    timezone: "Asia/Kolkata"
  });

  nextRunAt = Date.now() + getRandomInterval();

  console.log(
    "[Promo Demo Withdrawal] Cron started. First simulated entry in about 1 minute."
  );
}

module.exports = {
  startPromoDemoWithdrawalCron,
  processPromoDemoWithdrawal
};
