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
    const smartfindOrigin = new URL(SMARTFIND_URL).origin;

    const isJobsResponse = response => {
        const url = new URL(response.url());

        return url.origin === smartfindOrigin &&
            url.pathname === "/api/job/available" &&
            response.request().method() === "POST";
    };

    await page.goto("about:blank");

    await page.goto("about:blank");

    const [response] = await Promise.all([
        page.waitForResponse(isJobsResponse, { timeout: 20000 }),

        page.goto(SMARTFIND_URL, {
            waitUntil: "domcontentloaded",
            timeout: 20000
        })
    ]);

    if (!response.ok()) {
        throw new Error(`SmartFind returned HTTP ${response.status()}`);
    }

    const jobs = await response.json();

    if (!Array.isArray(jobs)) {
        throw new Error("SmartFind did not return a job array");
    }

    return jobs;
}

async function signInIfNeeded(page) {
    const url = new URL(page.url());

    if (url.origin === new URL(SMARTFIND_URL).origin &&
        url.pathname === "/logOnInitAction.do") {

        const link = page.locator(
            'a[href="/sso/oidc/login/2/?source=web"]'
        );

        const option = link.locator(":scope > div");

        const linkVisible = await link.isVisible();

        console.log("Link visible:", linkVisible);
        console.log("Microsoft div visible:", await option.isVisible());
        console.log("Sign-in section visible:",
            await page.locator("#supportedBrowser").isVisible()
        );

        console.table(await option.evaluate(element => {
            const rows = [];

            for (let node = element; node; node = node.parentElement) {
                const style = getComputedStyle(node);
                const rect = node.getBoundingClientRect();

                rows.push({
                    tag: node.tagName,
                    id: node.id,
                    display: style.display,
                    visibility: style.visibility,
                    width: rect.width,
                    height: rect.height
                });
            }

            return rows;
        }));

        const microsoft = link.getByText("Microsoft", {
            exact: true
        });

        console.log("Microsoft text visible: ", await microsoft.isVisible());

        await microsoft.click({ timeout: 10000 });

        await page.waitForURL(SMARTFIND_URL, {
            timeout: 60000
        });

        console.log("Returned to Available Jobs.");
    }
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

    await signInIfNeeded(keepAlivePage);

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

            const url = new URL(scanPage.url());

            if (url.origin === new URL(SMARTFIND_URL).origin &&
                url.pathname === "/logOnInitAction.do") {

                try {
                    await signInIfNeeded(scanPage);
                } catch (loginError) {
                    console.error("Sign-in failed:", loginError.message);
                }
            }
        }
        // Wait before checking again
        await sleep(CHECK_INTERVAL);
    }



} // End of main()


main();