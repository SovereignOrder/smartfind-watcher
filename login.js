'use strict';

const { chromium } = require("playwright");
const readline = require("readline");

async function main() {
    const context = await chromium.launchPersistentContext(
        "./smartfind-profile",
        {
            headless: false
        }
    );

    const page = await context.newPage();

    await page.goto(
        "https://hcdsb.sfe.powerschool.com/ui/#/substitute/jobs/available"
    );

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });

    await new Promise((resolve) => {
        rl.question(
            "Log into SmartFind, reach Available Jobs, then press Enter...",
            () => {
                rl.close();
                resolve();
            }
        );
    });

    console.log("Login session saved.");

    await context.close();
}

main();