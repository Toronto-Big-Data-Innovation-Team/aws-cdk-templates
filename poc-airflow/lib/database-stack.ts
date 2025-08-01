import * as cdk from 'aws-cdk-lib';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import 'dotenv/config';

interface DatabaseStackProps extends cdk.StackProps {
  vpc: ec2.Vpc;
}

export class DatabaseStack extends cdk.Stack {
    readonly postgres: rds.DatabaseInstance;
    readonly dbSecurityGroup: cdk.aws_ec2.SecurityGroup;
    readonly dbSecret: secretsmanager.ISecret;

    constructor(scope: cdk.App, id: string, props: DatabaseStackProps) {
        super(scope, id, props);
        
        this.dbSecurityGroup = new ec2.SecurityGroup(this, 'DbSecurityGroup', {
            vpc: props.vpc,
            description: 'Allow ECS tasks to access RDS',
            allowAllOutbound: true,
            });

        this.postgres = new rds.DatabaseInstance(this, 'AirflowDb', {
        engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_15 }),
        vpc: props.vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        publiclyAccessible: false,
        instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MICRO),
        credentials: rds.Credentials.fromGeneratedSecret(process.env.DB_SECRET!),
        multiAz: false,
        allocatedStorage: 20,
        databaseName: 'airflow',
        securityGroups: [this.dbSecurityGroup],
        });

        this.dbSecret = this.postgres.secret!;
    }
    public get dbEndpointAddress(): string {
        return this.postgres.dbInstanceEndpointAddress;
    }
}
