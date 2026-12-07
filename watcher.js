'use strict';

process.loadEnvFile();

const { chromium } = require("playwright");
const SMARTFIND_URL =
    "https://hcdsb.sfe.powerschool.com/ui/#/substitute/jobs/available";

const CHECK_INTERVAL = 60000;
const NTFY_TOPIC = process.env.NTFY_TOPIC;

if (!NTFY_TOPIC) {
    throw new Error("NTFY_TOPIC is missing.");
}

// Wait for specified no. of ms
function sleep(milliseconds) {
    return new Promise((resolve) => {
        setTimeout(resolve, milliseconds)
    });
}

async function sendNotification(job) {
    const response = await fetch(
        `https://ntfy.sh/${NTFY_TOPIC}`,
        {
            method: "POST",

            headers: {
                "Title": "SMARTFIND - NEW EA JOB",
                "Priority": "high"
            },

            body:
                `School: ${job.locationName}\n` +
                `Classification: ${job.classfName}\n` +
                `Start: ${job.jobStart}\n` +
                `End: ${job.jobEnd}\n` +
                `Job ID: ${job.jobId}`
        }
    );

    if (!response.ok) {
        throw new Error(
            `ntfy returned HTTP ${response.status}`
        );
    }
}

// Start Listening before loading SmartFind
async function getAvailableJobs(page) {
        // Start each scan from a blank page.
        await page.goto("about:blank");

        // Start listening before SmartFind loads.
        const [response] = await Promise.all([
            page.waitForResponse(
                response =>
                    new URL(response.url()).pathname === "/api/job/available" &&
                    response.request().method() === "POST",
                { timeout: 20000 }
            ),

            page.goto(SMARTFIND_URL, {
                waitUntil: "domcontentloaded",
                timeout: 20000
            })
        ]);

        if (!response.ok()) {
            throw new Error(
                `SmartFind returned HTTP ${response.status()}`
            );
        }

        const jobs = await response.json();

        if (!Array.isArray(jobs)) {
            throw new Error("SmartFind did not return a job array");
        }

        return jobs;

        // Leaves SmartFind to create a fresh initialization of the SmartFind app
        // Done to bypass the HTTP 400 Response from a normal SmartFind reload 
        // await page.goto("about:blank");

        // Start listening BEFORE loading SmartFind
        // const responsePromise = page.waitForResponse(
        //     response =>
        //         response.url().includes("/api/job/available") &&
        //         response.request().method() === "POST" &&
        //         response.status() === 200,
        //     {
        //         timeout: 20000
        //     }
        // );

        // Load SmartFind from blank page
        // await page.goto(SMARTFIND_URL);

        // Wait for SmartFind's successful available jobs request
        // const response = await page.request.fetch(
        //     availableRequest
        // );

        // if (!response.ok()) {
        //     throw new Error(
        //         `SmartFind returned HTTP ${response.status()}`
        //     );
        // }

        // // Convert JSON response into Javascript data
        // return await response.json();
    }

    async function main() {
        console.log("Starting SmartFind Watcher...");

        // Context = Persistent Browser environment
        const context = await chromium.launchPersistentContext(
            "./smartfind-profile",
            {
                headless: false
            }
        );

        // Use the initial tab if one is available.
        const keepAlivePage =
            context.pages()[0] ?? await context.newPage();

        // Leave SmartFind open in this tab.
        await keepAlivePage.goto(SMARTFIND_URL, {
            waitUntil: "domcontentloaded",
            timeout: 20000
        });

        // Use a separate tab for scans.
        const scanPage = await context.newPage();

        let knownJobIds = new Set();
        let initialized = false;

        while (true) {

            try {
                const jobs = await getAvailableJobs(scanPage);

                console.log(
                    `[${new Date().toLocaleTimeString()}] ` +
                    `${jobs.length} available job(s)`
                );

                const currentJobIds = new Set(
                    jobs.map(job => job.jobId)
                );

                if (!initialized) {
                    knownJobIds = currentJobIds;
                    initialized = true; // If this is the 1st successful scan

                    console.log(
                        `Initial state recorded: ${jobs.length} existing job(s).`
                    );
                }

                else {
                    for (const job of jobs) {
                        if (!knownJobIds.has(job.jobId)) {
                            console.log("\n🚨 NEW SMARTFIND JOB 🚨");
                            console.log(`School: ${job.locationName}`);
                            console.log(`Classification: ${job.classfName}`);
                            console.log(`Start: ${job.jobStart}`);
                            console.log(`End: ${job.jobEnd}`);
                            console.log(`Job ID: ${job.jobId}\n`);

                            try {
                                await sendNotification(job);

                                console.log("ntfy notification sent.");
                            } catch (error) {
                                console.error(
                                    "ntfy notification failed:",
                                    error.message
                                );
                            }
                        }
                    }
                }

                knownJobIds = currentJobIds;

                console.dir(jobs, { depth: null });

            } catch (error) {
                console.error(
                    `[${new Date().toLocaleTimeString()}] Scan failed:  `,
                    error.message.split("\n")[0]
                );
            }
            // Wait before checking again
            await sleep(CHECK_INTERVAL);
        }

    } // End of main()


    main();