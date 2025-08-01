#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { NetworkStack } from '../lib/network-stack';
import { EcsStack } from '../lib/ecs-stack';
import { DatabaseStack } from '../lib/database-stack';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import 'dotenv/config';

const app = new cdk.App();

const networkStack = new NetworkStack(app, 'NetworkStack');
const db = new DatabaseStack(app, 'DatabaseStack', { vpc: networkStack.vpc });

const webserverSecretKey = secretsmanager.Secret.fromSecretNameV2(
    db,
    'AirflowWebserverSecretKeyLookup',
    process.env.AIRFLOW_INFRA_SECRET! 
);

new EcsStack(app, 'EcsStack', {
    vpc: networkStack.vpc,
    dbSecret: db.dbSecret,
    dbSecurityGroupId: db.dbSecurityGroup.securityGroupId,
    webserverSecretKey
});