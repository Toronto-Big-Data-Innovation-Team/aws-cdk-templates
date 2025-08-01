import * as cdk from 'aws-cdk-lib';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs_patterns from 'aws-cdk-lib/aws-ecs-patterns';
import 'dotenv/config';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as logs from 'aws-cdk-lib/aws-logs';

interface EcsStackProps extends cdk.StackProps {
    vpc: ec2.Vpc;
    dbSecret: secretsmanager.ISecret
    dbSecurityGroupId: string;
    webserverSecretKey: secretsmanager.ISecret;
}

export class EcsStack extends cdk.Stack {
    readonly ecsSecurityGroup: ec2.SecurityGroup;
    constructor(scope: cdk.App, id: string, props: EcsStackProps) {
    super(scope, id, props);

    const cluster = new ecs.Cluster(this, 'DataOpsCluster', {
        vpc: props.vpc,
    });

    
    const logGroup = new logs.LogGroup(this, 'AirflowLogGroup', {
        logGroupName: '/ecs/airflow',
        removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    
    this.ecsSecurityGroup = new ec2.SecurityGroup(this, 'EcsSecurityGroup', {
        vpc: props.vpc,
        description: 'ECS task security group',
        allowAllOutbound: true,
    });

    const importedDbSecurityGroup = ec2.SecurityGroup.fromSecurityGroupId(
            this,
            'ImportedDbSecurityGroup',
            props.dbSecurityGroupId
        );
    
    importedDbSecurityGroup.addIngressRule(
            this.ecsSecurityGroup,
            ec2.Port.tcp(5432),
            'Allow ECS tasks to connect to RDS'
        );

    const apiRepo = ecr.Repository.fromRepositoryArn(
        this,
        'airflow/airflow_api',
        process.env.API_IMAGE_ARN!
    );
    const dagRepo = ecr.Repository.fromRepositoryArn(
        this,
        'airflow/airflow_dag_processor',
        process.env.DAG_IMAGE_ARN!
    );
    const schedulerRepo = ecr.Repository.fromRepositoryArn(
        this,
        'airflow/airflow_scheduler',
        process.env.SCHEDULER_IMAGE_ARN!
    );

    const dbUsername = props.dbSecret.secretValueFromJson('username').unsafeUnwrap();
    const dbPassword = props.dbSecret.secretValueFromJson('password').unsafeUnwrap();
    const dbHost = props.dbSecret.secretValueFromJson('host').unsafeUnwrap();
    const dbPort = props.dbSecret.secretValueFromJson('port').unsafeUnwrap();
    const dbName = props.dbSecret.secretValueFromJson('dbname').unsafeUnwrap(); 

    const sqlalchemyConnString = cdk.Fn.sub(
    'postgresql+psycopg2://${username}:${password}@${host}:${port}/${dbname}',
        {
            username: dbUsername,
            password: dbPassword,
            host: dbHost,
            port: dbPort,
            dbname: dbName,
        }
    );

    const DataOpsTask = new ecs.FargateTaskDefinition(this, 'DataOpsTask', {
        cpu: 4096,
        memoryLimitMiB: 8192,
    });
    const apiContainer = DataOpsTask.addContainer('airflow-apiserver', {
        image: ecs.ContainerImage.fromEcrRepository(apiRepo),
        memoryLimitMiB: 1024,
        cpu: 512,
        environment: {
            AIRFLOW__DATABASE__SQL_ALCHEMY_CONN: sqlalchemyConnString,
            AIRFLOW__WEBSERVER__SECRET_KEY:props.webserverSecretKey.secretValue.unsafeUnwrap(),
        },
        portMappings: [{ containerPort: 8080 }],        
        logging: ecs.LogDriver.awsLogs({
            streamPrefix: 'airflow-apiserver',
            logGroup,
        }),
    });

    DataOpsTask.addContainer('dag-processor', {
        image: ecs.ContainerImage.fromEcrRepository(dagRepo),
        memoryLimitMiB: 1024,
        cpu: 512,
        environment: {
            AIRFLOW__DATABASE__SQL_ALCHEMY_CONN: sqlalchemyConnString,
        },
    });

    DataOpsTask.addContainer('scheduler', {
        image: ecs.ContainerImage.fromEcrRepository(schedulerRepo),
        memoryLimitMiB: 1024,
        cpu: 512,
        environment: {
            AIRFLOW__DATABASE__SQL_ALCHEMY_CONN: sqlalchemyConnString,
        },
    });
    
    const fargateService = new ecs_patterns.ApplicationLoadBalancedFargateService(this, 'Airflow', {
        cluster,
        taskDefinition: DataOpsTask,
        publicLoadBalancer: true,
        listenerPort: 80,
        minHealthyPercent: 100,
        maxHealthyPercent: 200,
        taskSubnets: {
            subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
        },     
        securityGroups: [this.ecsSecurityGroup],
    });

    fargateService.targetGroup.configureHealthCheck({
        path: '/',
        port: '8080',
    });
  }
}
