// Little-endian IEEE float machines. cc -O2 run.c -lm -o run
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <stdlib.h>
#include <math.h>
#define V 401
static char words[V][64];
static float w[V*8], a[32*26], b[26], d[26*V], f[V];
static void read_array(FILE *file, float *dest, int n){
    float s;
    if(!fread(&s,4,1,file)) exit(2);
    for(int i=0;i<n;i++){
        int x=fgetc(file);
        if(x==EOF) exit(2);
        dest[i]=s*(int8_t)x;
    }
}
int main(int argc, char **argv){
    FILE *fp=fopen("vocab.txt","r");
    if(!fp) return 1;
    for(int i=0;i<V;i++) if(fscanf(fp,"%63s",words[i])!=1) return 2;
    fclose(fp);
    fp=fopen("weights.bin","rb");
    uint16_t header[6];
    if(!fp || fread(header,2,6,fp)!=6 || memcmp(header,"LUM1",4)
       || header[2]!=4 || header[3]!=8 || header[4]!=26 || header[5]!=V) return 2;
    read_array(fp,w,V*8); read_array(fp,a,32*26); read_array(fp,b,26);
    read_array(fp,d,26*V); read_array(fp,f,V); fclose(fp);
    int ctx[4]={0};
    for(int i=1;i<argc;i++){
        memmove(ctx,ctx+1,3*sizeof(int));
        ctx[3]=0;
        for(int j=2;j<V;j++) if(!strcmp(words[j],argv[i])) ctx[3]=j;
    }
    for(int t=0;t<20;t++){
        double z[26],high=-INFINITY;
        int id=1;
        for(int j=0;j<26;j++){
            double s=b[j];
            for(int i=0;i<32;i++) s+=(double)w[ctx[i/8]*8+i%8]*a[i*26+j];
            z[j]=tanh(s);
        }
        for(int i=1;i<V;i++){
            double s=f[i];
            for(int j=0;j<26;j++) s+=z[j]*d[j*V+i];
            if(s>high){id=i;high=s;}
        }
        if(id==1) break;
        printf("%s%s", t?" ":"", words[id]);
        memmove(ctx,ctx+1,3*sizeof(int)); ctx[3]=id;
    }
    puts("");
    return 0;
}
